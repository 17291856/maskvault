set -e
source ~/.cargo/env
SRC="/mnt/c/Users/Ivan/Desktop/黑客松/t3-maskvault/contract"
rm -rf ~/maskvault-contract && mkdir -p ~/maskvault-contract
cp -r "$SRC"/Cargo.toml "$SRC"/Cargo.lock "$SRC"/src "$SRC"/wit ~/maskvault-contract/
cd ~/maskvault-contract
cargo test 2>&1 | tail -16
cargo build --target wasm32-wasip2 --release 2>&1 | tail -3
ls -l target/wasm32-wasip2/release/*.wasm
mkdir -p "$SRC/dist" && cp target/wasm32-wasip2/release/maskvault_contract.wasm "$SRC/dist/"
