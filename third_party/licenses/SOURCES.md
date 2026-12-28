# Pinned Upstream Licence & Runtime Notice Sources

Except for `libm-file-notices.txt`, every file in this directory is a verbatim upstream licence or Rust 1.97.1 toolchain copyright notice for components compiled into the `wasm32-unknown-unknown` binary whose `.crate` tarballs do not ship standalone licence files, or which come from the linked Rust 1.97.1 standard library runtime.

## Rust Crates (pinned to exact `.cargo_vcs_info.json` commits)

| Local file | Crate | Upstream source |
| --- | --- | --- |
| `parry3d-0.31.1-LICENSE` | `parry3d 0.31.1` | https://github.com/dimforge/parry/blob/3383f51cbbe9af70565427e7a66c605e1557c1fc/LICENSE |
| `rapier3d-0.36.1-LICENSE` | `rapier3d 0.36.1` | https://github.com/dimforge/rapier/blob/475caa3ff4646fd9a796b67d14116256f4962bc7/LICENSE |
| `profiling-1.0.18-LICENSE-APACHE` | `profiling 1.0.18` | https://github.com/aclysma/profiling/blob/8271551172eb6fa4cba47369aedd93790c623df9/LICENSE-APACHE |
| `profiling-1.0.18-LICENSE-MIT` | `profiling 1.0.18` | https://github.com/aclysma/profiling/blob/8271551172eb6fa4cba47369aedd93790c623df9/LICENSE-MIT |
| `rstar-0.13.1-LICENSE-APACHE` | `rstar 0.13.1` | https://github.com/georust/rstar/blob/72ca121d1c0f835e1a3bb975d45fd1b115da1b95/LICENSE-APACHE |
| `rstar-0.13.1-LICENSE-MIT` | `rstar 0.13.1` | https://github.com/georust/rstar/blob/72ca121d1c0f835e1a3bb975d45fd1b115da1b95/LICENSE-MIT |

## Rust 1.97.1 Linked Standard Library Runtime

Extracted verbatim from the installed Rust 1.97.1 toolchain (`$(rustc --print sysroot)/share/doc/rust/COPYRIGHT-library.html` and `$(rustc --print sysroot)/share/doc/rust/licenses/`):

| Local file | Component | Toolchain source |
| --- | --- | --- |
| `rust-1.97.1-std-COPYRIGHT.txt` | `rust-std 1.97.1` (`std`, `core`, `alloc`, `panic_abort`) | `share/doc/rust/COPYRIGHT-library.html` (in-tree Standard Library section) |
| `rust-1.97.1-Apache-2.0.txt` | `rust-std 1.97.1` | `share/doc/rust/licenses/Apache-2.0.txt` |
| `rust-1.97.1-MIT.txt` | `rust-std 1.97.1` | `share/doc/rust/licenses/MIT.txt` |
| `rust-1.97.1-Unicode-3.0.txt` | `rust-std 1.97.1` (`library/core/src/unicode/unicode_data.rs`) | `share/doc/rust/licenses/Unicode-3.0.txt` |
| `rust-1.97.1-dlmalloc-0.2.13-LICENSE-APACHE.txt` | `dlmalloc 0.2.13` (Wasm allocator) | `share/doc/rust/COPYRIGHT-library.html` (`dlmalloc-0.2.13` notice) |
| `rust-1.97.1-dlmalloc-0.2.13-LICENSE-MIT.txt` | `dlmalloc 0.2.13` (Wasm allocator) | `share/doc/rust/COPYRIGHT-library.html` (`dlmalloc-0.2.13` notice) |

From the source of the same toolchain (`rust-src-1.97.1.tar.xz` on static.rust-lang.org, SHA-256 `e9a1e616d04c6845895c827a178b9227f7c7199f3f4a80af81ab3aff7b80156b`, folder `library/compiler-builtins/`):

| Local file | Component | Source |
| --- | --- | --- |
| `rust-1.97.1-compiler-builtins-LICENSE.txt` | `compiler_builtins` | `LICENSE.txt` |
| `rust-1.97.1-compiler-builtins-libm-LICENSE.txt` | the maths functions in `compiler_builtins` | `libm/LICENSE.txt` |
| `libm-file-notices.txt` | the same maths functions, and the `libm 0.2.16` crate | Collected from the comments of the single source files |

## Code in this repository that follows another source

| Local file | Used in | Upstream source |
| --- | --- | --- |
| `noise.js-9de8f01-LICENSE` | `web/sound-voices.ts` (pink and brown noise) | https://github.com/zacharydenton/noise.js/blob/9de8f017be73651b018cd92c0f4adc49f23cae8e/LICENSE |
