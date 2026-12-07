# Changelog

## 0.1.3 - 2026-12-07
- Changed: fetch SVN directory listings via WebDAV PROPFIND instead of parsing the SVN HTML pages
- Fixed: a mirror failure mid-run now aborts as unreachable (exit 4) instead of producing a partial report

## 0.1.2 - 2026-08-18
- Added: check that each plugin slug in "Requires Plugins" exists on the WordPress.org plugin directory

## 0.1.1 - 2026-08-10
- Added: check for unexpected files/directories in the SVN root and tags/ folder
- Added: check for unexpected files/directories in assets/ and blueprint.json presence
- Added: check for unexpected .zip files in trunk/ and the stable tag folder

## 0.1.0 - 2026-08-07
- Initial release
