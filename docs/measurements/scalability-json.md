# Scalability: latency vs number of connected clients

- Date: 2026-12-07
- Server: ws://localhost:3000
- Protocol: json, 200 messages per client, one every 10 ms, all clients sending at once
- Machine: 13th Gen Intel(R) Core(TM) i9-13900H, win32 10.0.26200, Node v24.14.1
- Latency = receive time - send time, same clock (all clients in one process)

| Clients | Sent | Received | Lost | Avg (ms) | Median (ms) | 95th pct (ms) | Max (ms) |
|---|---|---|---|---|---|---|---|
| 1 | 200 | 200 | 0 | 2.20 | 1.27 | 2.49 | 62.99 |
| 2 | 400 | 400 | 0 | 2.00 | 1.49 | 2.86 | 46.42 |
| 3 | 600 | 600 | 0 | 2.01 | 1.84 | 3.36 | 14.44 |
| 4 | 800 | 800 | 0 | 2.81 | 2.45 | 4.92 | 35.43 |
