# Releasing Reprocast

The CLI, web app and MCP server ship together. Set the release version once in `package.json`. The CLI, MCP server and Python wheel builder all read that value. The bug pack schema and MCP protocol have independent versions. The commands below use 0.3.0.

## Refresh the browser demo

GitHub Pages serves the `docs` directory on `main`. After changing the sample, shared modules or demo, run `node scripts/build-demo.mjs --pages` and review the generated files before committing. Keep private material out of this public directory. The test suite checks that the published files match the source.

## Verify and build

Start at the root of a clean checkout of the reviewed release commit with an empty or absent `dist` directory. Use Git, Node.js 22.13 or newer and a compatible npm CLI. For the Python launcher, use Python 3.10+ with pip, setuptools 77 or newer, wheel and Twine. The builder stages the runtime in a temporary directory and builds offline.

```sh
node --test
node bin/repro.mjs --version
node -e "require('node:fs').mkdirSync('dist',{recursive:true})"
npm pack --ignore-scripts --pack-destination dist
tar -tzf dist/reprocast-0.3.0.tgz
python scripts/build-wheel.py
python -m twine check dist/reprocast-0.3.0-py3-none-any.whl
python -m zipfile -l dist/reprocast-0.3.0-py3-none-any.whl
git archive --format=zip --prefix=reprocast-0.3.0/ -o dist/reprocast-0.3.0-source.zip HEAD
```

Inspect the file lists. Keep recordings, model weights, transcripts and credentials out of the release, apart from the fictional demo assets. Test the npm archive in a fresh prefix and the wheel in a new virtual environment. Both need Node on PATH.

```sh
npm install --prefix ./dist/npm-test --offline --no-audit --no-fund --ignore-scripts ./dist/reprocast-0.3.0.tgz
node dist/npm-test/node_modules/reprocast/bin/repro.mjs --version
node dist/npm-test/node_modules/reprocast/bin/repro.mjs pack --notes example
python -m venv dist/wheel-test
dist/wheel-test/bin/python -m pip install --no-index --no-deps dist/reprocast-0.3.0-py3-none-any.whl
dist/wheel-test/bin/reprocast --version
dist/wheel-test/bin/reprocast pack --notes example
```

On Windows, replace `dist/wheel-test/bin/` with `dist/wheel-test/Scripts/`. Check both launchers print `0.3.0` and return a JSON pack containing `example`. Exercise the [MCP example](docs/mcp.md) with each installed CLI. Verify capture permissions on any OS for which you claim device support.

Hash the exact files to upload. This command writes a portable checksum file without including the test environments.

```sh
python -c "import hashlib, pathlib as p; d=p.Path('dist'); files=['reprocast-0.3.0.tgz','reprocast-0.3.0-py3-none-any.whl','reprocast-0.3.0-source.zip']; (d/'SHA256SUMS').write_text(''.join(hashlib.sha256((d/f).read_bytes()).hexdigest()+'  '+f+'\n' for f in files),encoding='ascii',newline='\n')"
```

## Publish the verified files

1. In [PatrykDIA/reprocast](https://github.com/PatrykDIA/reprocast), create the release at the exact tested commit with tag `v0.3.0`. Attach the three verified archives and `SHA256SUMS`. Check the public downloads against the checksums. Keep older demo links intact unless a replacement has been published.
2. Verify the npm registry and account with `npm config get registry` and `npm whoami`. Review `npm publish ./dist/reprocast-0.3.0.tgz --access public --dry-run`. Keep the leading `./` on local archives. Publish the same bytes using `npm publish ./dist/reprocast-0.3.0.tgz --access public` and complete [npm verification](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification/).
3. Run `npm view reprocast@0.3.0 version dist.integrity dist-tags.latest --json --prefer-online`. Confirm the public version and latest tag. Compare the registry integrity string with the result of the command below. If the release is missing, recheck before taking further action. Avoid duplicate publishes.

```sh
node -e "console.log('sha512-'+require('node:crypto').createHash('sha512').update(require('node:fs').readFileSync('dist/reprocast-0.3.0.tgz')).digest('base64'))"
```

4. With PyPI publishing access, upload the tested wheel using `python -m twine upload dist/reprocast-0.3.0-py3-none-any.whl`. Follow the [PyPI publishing instructions](https://packaging.python.org/en/latest/tutorials/packaging-projects/). Verify the public wheel hash and install in a separate environment before advertising PyPI availability. Never commit credentials.
5. Once the GitHub tarball is publicly downloadable, update `Formula/reprocast.rb` on the default branch to its release URL and SHA-256 from `SHA256SUMS`. The repository doubles as a [custom Homebrew tap](https://docs.brew.sh/How-to-Create-and-Maintain-a-Tap). Check on a fresh Homebrew host.

```sh
brew tap patrykdia/reprocast https://github.com/PatrykDIA/reprocast.git
brew install patrykdia/reprocast/reprocast
brew test patrykdia/reprocast/reprocast
```

## After launch

Check that each public link works from a signed-out session. Publish a demo in a community that welcomes project launches, identify yourself as the maintainer and invite reproducible feedback. Track outside contributions, concrete issue reports and sustained weekly package downloads separately. Exclude your own tests and known automation where possible. Download counts are not counts of unique users.
