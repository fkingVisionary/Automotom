# research

Research material kept in the repository for reference. Nothing here is code that the product runs, and nothing here is built, linted or tested.

## frozen/

Frozen research bundles, preserved byte for byte as their authors produced them. **Never edit, regenerate, reformat, normalise or replace a file here.** A correction is a new bundle beside the old one, never a change to it.

The repository keeps them unchanged by construction:

- `.gitattributes` turns off line-ending normalisation under `research/frozen/` (R1/R2's CSV files end their lines with CR LF);
- `.gitignore` keeps their run logs, which `*.log` would otherwise drop;
- Prettier and ESLint ignore the directory.

### recalibration-r1-r2

The frozen bundle of research R1 (multiplicity under the qualification gate, 74 cells) and R2 (the loss bound), authorised by the supervisor on 18 November 2026. Preserved here on 2026-11-24, on the owner's authorization of that day.

| What                       | Value                                                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Directory                  | `research/frozen/recalibration-r1-r2/`: 80 files and their manifest, as produced                                        |
| Manifest                   | `MANIFEST.sha256`, sha256 `4a61bb89f6880eb6a89b05565917070d029bf4e4da74dabb37a57104196b6f77`                            |
| Archive of the same bundle | `research/frozen/recalibration-r1-r2.tar.gz`, sha256 `3cfcc85712fe3f9f87ce7ce67bd5701c3cdb417afae41edcd012d06ec45c515e` |

To verify, from the repository root:

```sh
(cd research/frozen/recalibration-r1-r2 && sha256sum -c MANIFEST.sha256)   # 80 lines, each "OK"
sha256sum research/frozen/recalibration-r1-r2/MANIFEST.sha256 research/frozen/recalibration-r1-r2.tar.gz   # compare with the table
```

The bundle is a read-only reference for the research engine of environment A (`modules/research`): its constants, its e-process code and its frozen outputs are what the engine is checked against. Nothing reads it at run time.
