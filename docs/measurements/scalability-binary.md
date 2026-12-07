# Scalability: latency vs number of connected clients

- Date: 2026-12-07
- Server: ws://localhost:3000
- Protocol: binary, 200 messages per client, one every 10 ms, all clients sending at once
- Machine: 13th Gen Intel(R) Core(TM) i9-13900H, win32 10.0.26200, Node v24.14.1
- Latency = receive time - send time, same clock (all clients in one process)

| Clients | Sent | Received | Lost | Avg (ms) | Median (ms) | 95th pct (ms) | Max (ms) |
|---|---|---|---|---|---|---|---|
| 1 | 200 | 200 | 0 | 1.35 | 1.27 | 2.05 | 3.80 |
| 2 | 400 | 400 | 0 | 1.89 | 1.74 | 3.76 | 6.72 |
| 3 | 600 | 600 | 0 | 2.24 | 2.07 | 3.77 | 7.29 |
| 4 | 800 | 800 | 0 | 2.65 | 2.49 | 4.69 | 8.99 |
