# BhMS performance measurements

Local Windows x86-64, 23 December 2026. These measurements pair the archived Node baseline with a new Rust 1.0.0-rc.1 run on the same machine. The runs were at different times and machine load can vary. Each cell lists **Node / Rust**. Measurements include reading the complete HTTP response body. They exclude React rendering, IndexedDB processing, TLS and network latency beyond loopback.

At 50,000 records the median single-record save went from **403.90 ms to 2.1 ms**. The Rust response contained just 345 bytes. The initial GET took **495.57 ms** compared with 97.05 ms for Node. Import at this size also took longer in this run. Rust streams full snapshots to bound memory, with a measured process peak of 84.73 MiB across the full workload. Profile full snapshot latency, imports and the small-collection two-user p95 on the target hardware before sizing capacity.

## Startup, memory and bulk work

| Records per user | Startup ms | Idle MiB | Peak MiB | Bulk import ms | Initial GET ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 302.45 / 71.68 | 69.95 / 9.52 | 102.67 / 42.04 | 7.8 / 5 | 1.22 / 2.37 |
| 1,000 | 288.66 / 59.51 | 69.45 / 9.52 | 118.41 / 42.06 | 32.26 / 35.8 | 2.33 / 11 |
| 5,000 | 276.16 / 52.76 | 69.43 / 9.51 | 168.53 / 42.04 | 108.35 / 84.71 | 8.87 / 46.48 |
| 10,000 | 288.78 / 64.94 | 70.67 / 9.53 | 206.78 / 42.04 | 174.43 / 144.34 | 15.77 / 91.36 |
| 50,000 | 297.46 / 54.19 | 69.45 / 9.54 | 333.12 / 84.73 | 759.03 / 965.31 | 97.05 / 495.57 |

## Save latency and concurrency

| Records per user | Median ms | p95 ms | Two-user median ms | Two-user p95 ms | Two-user requests/s |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 2.20 / 2.67 | 2.64 / 3.33 | 2.73 / 3.92 | 3.08 / 13.09 | 640.41 / 286.74 |
| 1,000 | 8.77 / 2.34 | 13.83 / 2.92 | 13.22 / 3.48 | 17.70 / 10.36 | 116.07 / 367.94 |
| 5,000 | 37.76 / 2.5 | 45.56 / 3.04 | 59.83 / 3.86 | 76.45 / 12.42 | 26.23 / 377.65 |
| 10,000 | 75.17 / 2.25 | 89.48 / 3.88 | 118.29 / 3.13 | 161.70 / 13.81 | 12.98 / 366.33 |
| 50,000 | 403.90 / 2.1 | 424.86 / 3.26 | 617.40 / 3.34 | 831.69 / 12.5 | 2.44 / 426.76 |

## Uncompressed response body bytes

| Records per user | Import | Initial GET | Last single save |
| ---: | ---: | ---: | ---: |
| 100 | 18,816 / 18,825 | 18,816 / 18,864 | 18,830 / 345 |
| 1,000 | 188,916 / 188,925 | 188,916 / 188,964 | 188,930 / 345 |
| 5,000 | 952,916 / 952,925 | 952,916 / 952,964 | 952,930 / 345 |
| 10,000 | 1,907,916 / 1,907,925 | 1,907,916 / 1,907,964 | 1,907,930 / 345 |
| 50,000 | 9,627,916 / 9,627,925 | 9,627,916 / 9,627,964 | 9,627,930 / 345 |

## Method and reproduction

The original Node 22.18.0 results are retained for comparison. The current harness runs the locked Rust release build (stable 1.100.1, GNU Windows). Both used production settings, a fresh temporary WAL database per size and protected setup. The HTTP client supplied matching HTTPS origin and trusted proxy headers over loopback. The old server ignored the sync opt-in header. To repeat the Rust measurements, run the following from the project root.

```sh
cargo build --release --locked
python -m pip install psutil
python scripts/benchmark.py
```

- Each size starts with a new empty database. Startup measures process launch through first /healthz response, including schema creation and port polling. Idle is server RSS 250 ms later, before setup. The sampled peak covers setup, hashing, imports, reads and saves at 10 ms intervals. Shorter peaks may be missed.
- After setup, create and sign in a second user. Each gets the indicated number of independent synthetic owned miniature rows, with names, quantities, status and timestamps. No photos, catalog labels or pre-existing records. Import measures the first user's single PATCH body and response. Initial load is that user's first complete GET after import. These are one observation per size.
- Send 21 sequential changes to one record's notes. Then issue 12 pairs of simultaneous saves on independent accounts, with both requests completing before the next pair. Measure median and nearest-rank p95 over 21 and 24 requests respectively. Throughput includes pair coordination. These short samples are sensitive to disk flushes and scheduling. Same-account conflicts have separate correctness tests.
- Results are specific to this machine, dataset, filesystem and process configuration. Collection size is the amount imported after startup. No existing-database startup or migration latency is inferred. The 50,000-record import uses one request within the 25 MiB cap. Richer input can reach that cap at a smaller row count.
