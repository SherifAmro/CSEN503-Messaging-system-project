# Scalability: latency vs number of connected clients

- Date: 2026-12-06
- Server: ws://localhost:3000
- Protocol: binary, 200 messages per client, one every 10 ms, all clients sending at once
- Machine: 13th Gen Intel(R) Core(TM) i9-13900H, win32 10.0.26200, Node v24.14.1
- Latency = receive time - send time, same clock (all clients in one process)

| Clients | Sent | Received | Lost | Avg (ms) | Median (ms) | 95th pct (ms) | Max (ms) |
|---|---|---|---|---|---|---|---|
| 1 | 200 | 200 | 0 | 0.39 | 0.38 | 0.59 | 0.91 |
| 2 | 400 | 400 | 0 | 0.31 | 0.30 | 0.47 | 0.77 |
| 3 | 600 | 600 | 0 | 0.30 | 0.28 | 0.49 | 1.30 |
| 4 | 800 | 800 | 0 | 0.29 | 0.28 | 0.48 | 1.54 |
