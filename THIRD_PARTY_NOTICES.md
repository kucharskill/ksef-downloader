# Third-party components

The project uses npm dependencies under their respective licenses. The distributed
package includes the PDF renderer and its runtime dependencies, with their licenses.
Their source code is not copied into this repository.

- PDF: [`@mdab25/ksef-pdf` 1.1.4](https://github.com/mdabrowski25/ksef-pdf/tree/v1.1.4),
  MIT, Copyright (c) 2026 mdabrowski25. This independent Node adapter derives from
  [`CIRFMF/ksef-pdf-generator`](https://github.com/CIRFMF/ksef-pdf-generator), MIT,
  Copyright (c) 2025 CIRF. The dependency includes its own licenses and upstream notices.
  Its baseline is MF release 1.1.46, as recorded in its `UPSTREAM.md`.
- XAdES: [`xadesjs`](https://github.com/PeculiarVentures/xmldsigjs), MIT.
- PDF metadata: [`pdf-lib`](https://github.com/Hopding/pdf-lib), MIT.

PDF layouts come from the independent adapter. KSeF Downloader is not an official
product of the Ministry of Finance, and generated views do not establish XML schema
or tax compliance.
