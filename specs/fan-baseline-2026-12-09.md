# Fan baseline, exported 2026-12-09 (mbpfan dead since 2026-11-06; firmware control only)

Raw rows are kept 24 h, so this is the only copy of the 'before' figures. Times are PST.

## Raw (1 s), by CPU package temperature, 5 °C bins
```
       first                last          rows   rows_ge95  avg_rpm_80_90
-------------------  -------------------  -----  ---------  -------------
2026-12-09 13:40:56  2026-12-09 19:04:25  19192        655           4129

temp_bin   n    min_rpm  avg_rpm  max_rpm
--------  ----  -------  -------  -------
      40   123    482.0     1265   1973.0
      45    53   1182.0     1267   1312.0
      50  1426   1262.0     1338   3866.0
      55  3461   1262.0     1583   5949.0
      60  2194   1278.0     2312   6209.0
      65  2109   1216.0     2780   6206.0
      70  2944    931.0     2605   6206.0
      75  2249    803.0     2623   6207.0
      80  1345    475.0     3809   6208.0
      85  1514    859.0     4412   6207.0
      90  1119    402.0     4154   6206.0
      95   602   1291.0     3652   6204.0
     100    53   1837.0     2908   3990.0
```

## Per-minute history
```
       first                last          minutes  minutes_peaking_ge95  avg_rpm_80_90  max_rpm
-------------------  -------------------  -------  --------------------  -------------  -------
2026-11-14 03:12:00  2026-12-09 19:01:00      432                    54           4403     6209
```

Nothing here predates 2026-11-14, so no curve with mbpfan working survives.
