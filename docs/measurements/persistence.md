Setup: 200 messages per mode after 20 warm-up, 100-char text, 1 sender + 1 receiver, JSON protocol, server and clients on the same laptop (13th Gen Intel(R) Core(TM) i9-13900H, win32).

| Persistence | Latency type | Mean (ms) | Median (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---|---|---|---|---|---|
| ON (SQLite on disk) | delivery | 3.726 | 3.002 | 5.757 | 2.692 | 10.769 |
| ON (SQLite on disk) | ack | 3.690 | 2.969 | 5.595 | 2.670 | 10.669 |
| OFF (in memory) | delivery | 0.147 | 0.116 | 0.260 | 0.076 | 2.581 |
| OFF (in memory) | ack | 0.130 | 0.102 | 0.223 | 0.068 | 2.457 |

Persistence adds 3.579 ms to the mean delivery latency (3.726 ms vs 0.147 ms, 2434% more).
