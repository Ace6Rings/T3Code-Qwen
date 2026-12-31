# Optional passive simulation reference (review-only)

Use only for explicit, benign educational ideal RC low-pass or passive divider fixtures. It is not a T3 runtime tool, automatic skill action, local KiCad integration, arbitrary schematic simulator, or electrical/fabrication signoff.

Parent supplies an explicitly approved structured recipe, exact host consent and qualified engine choice. The adapter validates fixed topology, numeric units and bounded analyses; no raw netlist/control/shell/include/model/library paths, no auto-install or automatic cloud fallback. The auditor checks actual raw vector identity, sample axes/counts, expected analytic response/error gates and source, recipe, deck, raw and engine provenance. Unknown model or unavailable engine remains blocked. A separate analytic-only status is never native evidence. See [typed simulation audit contract](SIMULATION_AUDIT.md).

## Observed qualification

- Contained Debian 13 trixie ngspice CLI 44.2, official signed Debian package version 44.2+ds-1 amd64, data-only extracted to private scratch; no host install. Package, binary and signed repository hashes are in the reference source and [provenance](official-package-provenance.json). Native -n (no user init), fresh empty SPICE_SCRIPTS/SPICE_LIB_DIR/HOME, expected missing-spinit warning, no other diagnostics reported. OS denied syscall tracing; no claim of syscall-traced isolation. Exact source and resource limits: 256MiB VM, 10s CPU per process/15s each/30s total, 512KiB output file, 4096 samples per plot. No external model libraries.
- RC R=1kΩ C=1µF, ideal1V: DC error0V, 51 AC points max complex error2.48e-16, phase2.22e-16rad, cutoff analytic159.154943Hz, 267 transient points max finite-ramp error11.741µV. Final observed wall 0.332s.
- Divider 3.3V/1kΩ/2kΩ: actual2.2V and1.1mA; errors0V/2.17e-19A; wall0.318s. Native receipts/raw results independently reviewed in private evidence, **not shipped here**.
- KiCad9/10 Windows DLL and existing Linux shared-library mandatory pre-initialization script-disable calls faulted. These backends are blocked; no circuit ran. Do not run them or weaken the safety gate. The qualified CLI lives only on an explicitly authorized contained cloud profile. No local/native Windows or active project qualification.

## Optional reference tests and operator replay

From this directory, Python standard library only:
~~~sh
python3 -B analytic_reference.py recipe-rc.json
python3 -B analytic_reference.py recipe-divider.json
python3 -B test_intent.py
python3 -B test_raw_parser.py
~~~
The 25 pure/analytic tests and separate 15 actual native-raw/receipt tests passed in qualification; actual native raw tests skip until the two exact qualified operator run directories exist. Synthetic raw-parser tests do not constitute native evidence.

Do not run a native simulator or download anything automatically from the skill. A trusted operator may separately authorize exact official Debian package acquisition and signature validation, the same binary/package/signed InRelease pins and complete startup safety checks. The source deliberately requires these exact private relative paths (not present in this checkout): official-apt/download/ngspice_44.2+ds-1_amd64.deb, official-apt/extracted/usr/bin/ngspice, official-apt/lists/deb.debian.org_debian_dists_trixie_InRelease. No binary or installer is bundled. Changed repository metadata, missing package, other version or host blocks until requalified. On the independently qualified cloud host only, explicitly invoke:
~~~sh
python3 -B simulate_official.py recipe-rc.json --engine debian-ngspice-44.2 --name qualified-rc
python3 -B simulate_official.py recipe-divider.json --engine debian-ngspice-44.2 --name qualified-divider
python3 -B test_native_raw.py
~~~
Run names always fresh; failed or missing success receipt is unverified. No private circuits or model files sent to cloud without explicit permission. This is a trusted caller fixture reference, not a sandbox for hostile local code or filesystem users.

Credits and primary sources: [KiCad simulator documentation](https://docs.kicad.org/10.0/en/eeschema/eeschema.html), [ngspice control language](https://ngspice.sourceforge.io/ngspice-control-language-tutorial.html), [shared-library API](https://ngspice.sourceforge.io/shared.html), [Debian signed package provenance](https://packages.debian.org/trixie/ngspice), [ngspice CLI flags](https://manpages.debian.org/trixie/ngspice/ngspice.1.en.html), [APT archive authentication](https://manpages.debian.org/trixie/apt/apt-secure.8.en.html). Original reference code and synthetic fixtures; no third-party executable copied into this repository.

