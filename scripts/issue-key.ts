import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { formatPasskey16, issueVendorLicenseKey } from '../src/server/db.ts';

const args = process.argv.slice(2);
let batchCount = 1;
if (args.length > 1 && /^\d+$/.test(args[args.length - 1])) {
  batchCount = Math.max(1, Math.min(100, Number(args.pop())));
}
const restaurantName = args.join(' ').trim() || 'Client Restaurant';
const ledgerPath = path.resolve(process.cwd(), 'vendor-sales-ledger.csv');

if (!fs.existsSync(ledgerPath)) {
  fs.writeFileSync(ledgerPath, 'IssuedAt,RestaurantName,LicenseKey\n', 'utf8');
}

console.log('');
console.log('TableCraft Vendor License Issuer');
console.log('----------------------------------------------');

for (let i = 0; i < batchCount; i++) {
  const label = batchCount > 1 ? `${restaurantName} #${i + 1}` : restaurantName;
  const raw = issueVendorLicenseKey();
  const formatted = formatPasskey16(raw);
  const ts = new Date().toISOString();
  const safeName = label.replace(/"/g, '""');
  fs.appendFileSync(ledgerPath, `${ts},"${safeName}",${formatted}\n`, 'utf8');
  console.log(`${label.padEnd(28, ' ')} -> ${formatted}`);
}

console.log('');
console.log(`Saved to local vendor ledger: ${ledgerPath}`);
console.log('Keep this ledger private — share only the 16-letter key with the buyer.');
console.log('');
