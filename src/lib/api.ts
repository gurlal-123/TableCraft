import { useEffect, useRef } from 'react';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function useLiveSync(callback: () => void): void {
  const ref = useRef(callback);
  ref.current = callback;
  useEffect(() => {
    const handler = () => {
      ref.current();
    };
    window.addEventListener('tablecraft:sync', handler);
    return () => window.removeEventListener('tablecraft:sync', handler);
  }, []);
}

interface QueuedRequest {
  id: string;
  url: string;
  method: string;
  body: unknown;
  createdAt: string;
}

const OFFLINE_QUEUE_KEY = 'tablecraft_offline_sync_queue';

export function getOfflineQueue(): QueuedRequest[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function pushOfflineQueue(item: QueuedRequest): void {
  try {
    const q = getOfflineQueue();
    q.push(item);
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q));
  } catch {
    // ignore storage quota errors
  }
}

export async function flushOfflineQueue(): Promise<number> {
  const q = getOfflineQueue();
  if (q.length === 0) return 0;
  const remaining: QueuedRequest[] = [];
  let synced = 0;
  for (const item of q) {
    try {
      const resp = await fetch(item.url, {
        method: item.method,
        headers: {
          'Content-Type': 'application/json',
          ...(memoryAuthToken ? { Authorization: `Bearer ${memoryAuthToken}` } : {}),
        },
        body: item.body ? JSON.stringify(item.body) : undefined,
      });
      if (resp.ok) {
        synced++;
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // ignore
  }
  return synced;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: { method?: string; body?: unknown; queueIfOffline?: boolean } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (memoryAuthToken) {
    headers['Authorization'] = `Bearer ${memoryAuthToken}`;
  }

  try {
    const resp = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error((data as { error?: string }).error || `Request failed (${resp.status})`);
    }
    return data as T;
  } catch (err) {
    if (options.queueIfOffline && method !== 'GET' && !navigator.onLine) {
      pushOfflineQueue({
        id: `${Date.now()}`,
        url,
        method,
        body: options.body,
        createdAt: new Date().toISOString(),
      });
      return { queuedOffline: true } as T;
    }
    throw err;
  }
}

export function exportToCsv(filename: string, rows: Record<string, unknown>[]): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const csvLines = [
    headers.join(','),
    ...rows.map((row) =>
      headers
        .map((h) => {
          const val = String(row[h] ?? '').replace(/"/g, '""');
          return `"${val}"`;
        })
        .join(',')
    ),
  ];
  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function exportToExcelXml(filename: string, sheetName: string, rows: Record<string, unknown>[]): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escapeXml = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const headerCells = headers
    .map((h) => `<Cell><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
    .join('');

  const dataRows = rows
    .map((row) => {
      const cells = headers
        .map((h) => {
          const v = row[h];
          const type = typeof v === 'number' && !Number.isNaN(v) ? 'Number' : 'String';
          return `<Cell><Data ss:Type="${type}">${escapeXml(v)}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="${escapeXml(sheetName)}">
  <Table>
   <Row>${headerCells}</Row>
   ${dataRows}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename.endsWith('.xls') ? filename : `${filename}.xls`;
  link.click();
  URL.revokeObjectURL(link.href);
}
