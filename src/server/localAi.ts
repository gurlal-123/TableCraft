import { db } from './db.ts';

function validateLoopbackOllamaUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:') return null;
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface AiStatus {
  ollamaConnected: boolean;
  ollamaUrl: string;
  selectedModel: string;
  availableModels: string[];
  mode: 'ollama' | 'local-engine';
}

export async function checkOllamaStatus(): Promise<AiStatus> {
  const urlRow = db.prepare("SELECT value FROM settings WHERE key = 'ollama_url'").get() as { value: string } | undefined;
  const modelRow = db.prepare("SELECT value FROM settings WHERE key = 'ollama_model'").get() as { value: string } | undefined;
  const rawUrl = urlRow?.value || 'http://127.0.0.1:11434';
  const selectedModel = modelRow?.value || 'phi3:mini';
  const safeUrl = validateLoopbackOllamaUrl(rawUrl);

  if (!safeUrl) {
    return {
      ollamaConnected: false,
      ollamaUrl: 'http://127.0.0.1:11434',
      selectedModel,
      availableModels: [],
      mode: 'local-engine',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const resp = await fetch(`${safeUrl.origin}/api/tags`, { signal: controller.signal });
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as { models?: { name: string }[] };
      const models = (data.models || []).map((m) => m.name);
      return {
        ollamaConnected: true,
        ollamaUrl: safeUrl.origin,
        selectedModel,
        availableModels: models,
        mode: 'ollama',
      };
    }
  } catch {
    // Fallback gracefully to built-in offline SQLite engine
  }

  return {
    ollamaConnected: false,
    ollamaUrl: safeUrl.origin,
    selectedModel,
    availableModels: [],
    mode: 'local-engine',
  };
}

function gatherRestaurantContext(branchId: number) {
  const currency = (db.prepare("SELECT value FROM settings WHERE key = 'currency_symbol'").get() as { value: string } | undefined)?.value || '₹';
  const restaurantName = (db.prepare("SELECT value FROM settings WHERE key = 'restaurant_name'").get() as { value: string } | undefined)?.value || 'TableCraft Bistro';
  const todayStr = new Date().toISOString().slice(0, 10);

  const todayStats = db
    .prepare(
      `SELECT COUNT(*) as orderCount,
              COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','refunded') THEN total ELSE 0 END), 0) as revenue,
              COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','refunded') THEN tax_amount ELSE 0 END), 0) as tax
       FROM orders
       WHERE branch_id = ? AND date(created_at) = date(?)`
    )
    .get(branchId, todayStr) as { orderCount: number; revenue: number; tax: number };

  const todayCogs = db
    .prepare(
      `SELECT COALESCE(SUM(oi.qty * oi.unit_cost), 0) as cogs
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.branch_id = ? AND date(o.created_at) = date(?) AND o.status NOT IN ('cancelled','refunded')`
    )
    .get(branchId, todayStr) as { cogs: number };

  const todayExpenses = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE branch_id = ? AND date = ?`
    )
    .get(branchId, todayStr) as { total: number };

  const monthRevenue = db
    .prepare(
      `SELECT COUNT(*) as orders, COALESCE(SUM(total), 0) as revenue
       FROM orders
       WHERE branch_id = ? AND status NOT IN ('cancelled','refunded') AND created_at >= datetime('now', '-30 days')`
    )
    .get(branchId) as { orders: number; revenue: number };

  const monthExpenses = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE branch_id = ? AND date >= date('now', '-30 days')`
    )
    .get(branchId) as { total: number };

  const topItems = db
    .prepare(
      `SELECT oi.name, SUM(oi.qty) as qtySold, SUM(oi.qty * oi.unit_price) as sales, SUM(oi.qty * (oi.unit_price - oi.unit_cost)) as grossProfit
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.branch_id = ? AND o.status NOT IN ('cancelled','refunded')
       GROUP BY oi.name
       ORDER BY qtySold DESC
       LIMIT 5`
    )
    .all(branchId) as { name: string; qtySold: number; sales: number; grossProfit: number }[];

  const lowStock = db
    .prepare(
      `SELECT name, current_stock, min_stock, daily_usage, unit, cost_per_unit, expiry_date
       FROM inventory_items
       WHERE branch_id = ?
       ORDER BY (current_stock / MAX(daily_usage, 0.1)) ASC`
    )
    .all(branchId) as {
    name: string;
    current_stock: number;
    min_stock: number;
    daily_usage: number;
    unit: string;
    cost_per_unit: number;
    expiry_date: string;
  }[];

  const atRiskCustomers = db
    .prepare(
      `SELECT name, phone, total_spent, visit_count, last_visit
       FROM customers
       WHERE branch_id = ? AND segment = 'At-Risk'
       ORDER BY total_spent DESC`
    )
    .all(branchId) as { name: string; phone: string; total_spent: number; visit_count: number; last_visit: string }[];

  const vipCount = (db.prepare("SELECT COUNT(*) as c FROM customers WHERE branch_id = ? AND segment = 'VIP'").get(branchId) as { c: number }).c;

  const recentOrder = db
    .prepare(
      `SELECT o.order_number, o.total, o.subtotal, o.tax_amount, o.discount_amount, o.payment_method, o.created_at, c.name as customer_name
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.branch_id = ?
       ORDER BY o.id DESC LIMIT 1`
    )
    .get(branchId) as
    | {
        order_number: string;
        total: number;
        subtotal: number;
        tax_amount: number;
        discount_amount: number;
        payment_method: string;
        created_at: string;
        customer_name: string | null;
      }
    | undefined;

  return {
    currency,
    restaurantName,
    todayStats,
    todayCogs: todayCogs.cogs,
    todayExpenses: todayExpenses.total,
    monthRevenue,
    monthExpenses: monthExpenses.total,
    topItems,
    lowStock,
    atRiskCustomers,
    vipCount,
    recentOrder,
  };
}

function runDeterministicOfflineAi(prompt: string, branchId: number): { reply: string; suggestedAction?: { label: string; route: string } } {
  const q = prompt.toLowerCase();
  const ctx = gatherRestaurantContext(branchId);
  const c = ctx.currency;

  if (q.includes('profit') || q.includes('today') || q.includes('margin') || q.includes('earning')) {
    const grossProfit = ctx.todayStats.revenue - ctx.todayCogs;
    const netProfit = grossProfit - ctx.todayExpenses;
    const marginPct = ctx.todayStats.revenue > 0 ? ((grossProfit / ctx.todayStats.revenue) * 100).toFixed(1) : '0.0';
    return {
      reply: `Today's Profit Summary for ${ctx.restaurantName}:\n• Orders Today: ${ctx.todayStats.orderCount}\n• Gross Sales: ${c}${ctx.todayStats.revenue.toFixed(2)} (Tax: ${c}${ctx.todayStats.tax.toFixed(2)})\n• Food Cost (COGS): ${c}${ctx.todayCogs.toFixed(2)}\n• Gross Kitchen Profit: ${c}${grossProfit.toFixed(2)} (${marginPct}% gross margin)\n• Logged Operating Expenses Today: ${c}${ctx.todayExpenses.toFixed(2)}\n• Net Operating Position: ${c}${netProfit.toFixed(2)}\n\nTop margin driver today: ${ctx.topItems[0]?.name || 'Signature Mains'}.`,
      suggestedAction: { label: 'Open Profit Reports', route: 'reports' },
    };
  }

  if (q.includes('diwali') || q.includes('campaign') || q.includes('promo') || q.includes('marketing') || q.includes('offer')) {
    return {
      reply: `Ready-to-Launch Diwali Promotion Campaign:\n\nCampaign Name: Diwali Royal Feast\nTarget Segment: VIP (${ctx.vipCount} guests) & Regular Diners\nCoupon Code: DIWALI20 (20% off orders above ${c}1,200)\n\nWhatsApp / SMS Copy:\n"Celebrate Diwali at ${ctx.restaurantName}! Enjoy 20% OFF our wood-fired specials & artisanal desserts with code DIWALI20, plus complimentary Masala Chai Crème Brûlée for tables of 4+. Valid this festive week. Reply BOOK to reserve!"\n\nProjected Lift: Based on your ${c}${(ctx.monthRevenue.revenue / Math.max(ctx.monthRevenue.orders, 1)).toFixed(0)} average ticket, 15 redemptions will generate ~${c}${((ctx.monthRevenue.revenue / Math.max(ctx.monthRevenue.orders, 1)) * 15).toFixed(0)} in festive revenue.`,
      suggestedAction: { label: 'Create in Marketing', route: 'marketing' },
    };
  }

  if (q.includes('inventory') || q.includes('stock') || q.includes('predict') || q.includes('forecast') || q.includes('restock')) {
    const forecasts = ctx.lowStock.slice(0, 5).map((item) => {
      const daysLeft = item.current_stock / Math.max(item.daily_usage, 0.1);
      const needed7Days = Math.max(0, item.daily_usage * 7 - item.current_stock);
      const estCost = needed7Days * item.cost_per_unit;
      return `• ${item.name}: ${item.current_stock} ${item.unit} left (~${daysLeft.toFixed(1)} days). Order ${needed7Days.toFixed(1)} ${item.unit} (~${c}${estCost.toFixed(0)})`;
    });
    const totalPoEstimate = ctx.lowStock.slice(0, 5).reduce((acc, item) => {
      const needed = Math.max(0, item.daily_usage * 7 - item.current_stock);
      return acc + needed * item.cost_per_unit;
    }, 0);
    return {
      reply: `Next 7-Day Inventory Forecast (based on daily depletion rates):\n${forecasts.join('\n')}\n\nEstimated Weekly Restock Budget: ${c}${totalPoEstimate.toFixed(0)}.\nUrgent Note: Fresh Paneer & Fior di Latte Mozzarella have short shelf lives—schedule split mid-week delivery to minimize spoilage.`,
      suggestedAction: { label: 'Open Inventory & POs', route: 'inventory' },
    };
  }

  if (q.includes('re-engage') || q.includes('customer') || q.includes('message') || q.includes('win-back') || q.includes('vip')) {
    const names = ctx.atRiskCustomers.map((cu) => `${cu.name} (spent ${c}${cu.total_spent})`).join(', ') || 'lapsed diners';
    return {
      reply: `Customer Re-Engagement Plan:\nIdentified At-Risk Guests: ${names}.\n\nPersonalized WhatsApp / SMS Templates:\n1. Gentle Win-Back:\n"Hi {{name}}, we've missed hosting you at ${ctx.restaurantName}! Your ${c}150 welcome-back credit (code: WELCOME150) is waiting—plus our chefs just rolled out fresh Truffle Mushroom Sourdough. Reserve anytime!"\n\n2. VIP Appreciation:\n"Thank you for being a TableCraft VIP, {{name}}! You have loyalty points ready to redeem on your next dinner or takeaway."`,
      suggestedAction: { label: 'Message Customers', route: 'crm' },
    };
  }

  if (q.includes('declining') || q.includes('sales') || q.includes('slow') || q.includes('analy')) {
    return {
      reply: `Sales & Retention Diagnostic:\n1. Guest Retention Gap: ${ctx.atRiskCustomers.length} high-value repeat guests haven't visited in 30+ days—recovering them adds ~${c}${ctx.atRiskCustomers.reduce((s, x) => s + x.total_spent / Math.max(x.visit_count, 1), 0).toFixed(0)} per visit.\n2. High-Margin Winners: ${ctx.topItems.slice(0, 2).map((t) => `${t.name} (${t.qtySold} sold, ${c}${t.grossProfit.toFixed(0)} profit)`).join(' & ')}.\n3. Recommendations:\n• Bundle Rosemary Espresso Tonic (+80% margin) with Wood-Fired Pizzas as a lunch combo.\n• Enable QR Table Ordering on Patio tables to speed up evening turnarounds by ~12 mins.\n• Launch mid-week SMS coupon for At-Risk diners.`,
      suggestedAction: { label: 'View Sales Analytics', route: 'reports' },
    };
  }

  if (q.includes('monthly') || q.includes('report') || q.includes('summary')) {
    const avgTicket = ctx.monthRevenue.orders > 0 ? ctx.monthRevenue.revenue / ctx.monthRevenue.orders : 0;
    const net = ctx.monthRevenue.revenue - ctx.monthExpenses;
    return {
      reply: `30-Day Performance Report — ${ctx.restaurantName}:\n• Total Orders (30d): ${ctx.monthRevenue.orders}\n• Gross Revenue: ${c}${ctx.monthRevenue.revenue.toFixed(2)}\n• Average Ticket Size: ${c}${avgTicket.toFixed(2)}\n• Recorded Expenses: ${c}${ctx.monthExpenses.toFixed(2)}\n• Net Cash Position: ${c}${net.toFixed(2)}\n\nBest Sellers:\n${ctx.topItems.map((i, idx) => `${idx + 1}. ${i.name} — ${i.qtySold} units (${c}${i.sales.toFixed(0)})`).join('\n')}`,
      suggestedAction: { label: 'Export CSV / Excel / PDF', route: 'reports' },
    };
  }

  if (q.includes('menu') || q.includes('dish') || q.includes('improve')) {
    return {
      reply: `Menu Engineering Insights:\n• Stars (High Volume & Margin): ${ctx.topItems[0]?.name || 'Signature Butter Chicken'} and ${ctx.topItems[1]?.name || 'Truffle Mushroom Sourdough Pizza'}.\n• Beverage Upsell Opportunity: Pair Rosemary Espresso Tonic (79% margin) as a table-side add-on prompt in POS & QR Menu.\n• Prep Efficiency: Batching Paneer Tikka skewers ahead of 7 PM dinner rush trims ticket time from 14 mins to ~8 mins.`,
      suggestedAction: { label: 'Open POS Menu', route: 'pos' },
    };
  }

  if (q.includes('invoice') || q.includes('bill') || q.includes('receipt')) {
    const ro = ctx.recentOrder;
    if (!ro) {
      return { reply: 'No recent orders found yet. Create an order in POS Billing to generate an invoice.' };
    }
    return {
      reply: `Generated Tax Invoice Draft (${ro.order_number}):\nRestaurant: ${ctx.restaurantName}\nCustomer: ${ro.customer_name || 'Walk-in Guest'}\nSubtotal: ${c}${ro.subtotal.toFixed(2)}\nDiscount: -${c}${ro.discount_amount.toFixed(2)}\nTax: ${c}${ro.tax_amount.toFixed(2)}\nTotal Paid (${ro.payment_method.toUpperCase()}): ${c}${ro.total.toFixed(2)}\nDate: ${new Date(ro.created_at).toLocaleString()}\n\nYou can print or download any receipt directly from the Orders or POS screen.`,
      suggestedAction: { label: 'View Orders & Receipts', route: 'orders' },
    };
  }

  return {
    reply: `I am your local offline assistant for ${ctx.restaurantName}. Today you have ${ctx.todayStats.orderCount} orders totaling ${c}${ctx.todayStats.revenue.toFixed(2)}, with ${ctx.lowStock.filter((i) => i.current_stock <= i.min_stock).length} low-stock alerts.\n\nTry asking me:\n• "Show today's profits"\n• "Predict next week's inventory"\n• "Create Diwali promotion campaign"\n• "Generate customer re-engagement messages"\n• "Analyze declining sales"\n• "Create monthly report"`,
  };
}

export async function queryLocalAi(prompt: string, branchId: number): Promise<{
  reply: string;
  engine: string;
  suggestedAction?: { label: string; route: string };
}> {
  const status = await checkOllamaStatus();
  if (status.ollamaConnected && status.availableModels.length > 0) {
    const ctx = gatherRestaurantContext(branchId);
    const modelToUse = status.availableModels.includes(status.selectedModel)
      ? status.selectedModel
      : status.availableModels[0];

    const systemContext = `You are TableCraft Local AI, an offline restaurant operations assistant for "${ctx.restaurantName}".
Live SQLite Data:
- Currency: ${ctx.currency}
- Today Orders: ${ctx.todayStats.orderCount}, Revenue: ${ctx.currency}${ctx.todayStats.revenue.toFixed(2)}, COGS: ${ctx.currency}${ctx.todayCogs.toFixed(2)}, Expenses: ${ctx.currency}${ctx.todayExpenses.toFixed(2)}
- 30d Orders: ${ctx.monthRevenue.orders}, Revenue: ${ctx.currency}${ctx.monthRevenue.revenue.toFixed(2)}, Expenses: ${ctx.currency}${ctx.monthExpenses.toFixed(2)}
- Top Items: ${ctx.topItems.map((i) => `${i.name} (${i.qtySold} qty)`).join(', ')}
- Low Stock Items: ${ctx.lowStock.filter((i) => i.current_stock <= i.min_stock).map((i) => `${i.name}: ${i.current_stock}${i.unit}`).join(', ')}
- At-Risk Customers: ${ctx.atRiskCustomers.map((c) => c.name).join(', ')}
Give concise, practical, actionable answers using these exact numbers.`;

    try {
      const safeUrl = validateLoopbackOllamaUrl(status.ollamaUrl);
      if (safeUrl) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const resp = await fetch(`${safeUrl.origin}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: modelToUse,
            prompt: `${systemContext}\n\nUser Question: ${prompt}`,
            stream: false,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          const data = (await resp.json()) as { response?: string };
          if (data.response) {
            return {
              reply: data.response.trim(),
              engine: `Ollama (${modelToUse})`,
            };
          }
        }
      }
    } catch {
      // Fall back seamlessly to local deterministic engine
    }
  }

  const fallback = runDeterministicOfflineAi(prompt, branchId);
  return {
    reply: fallback.reply,
    engine: 'Built-In Offline SQLite Engine',
    suggestedAction: fallback.suggestedAction,
  };
}
