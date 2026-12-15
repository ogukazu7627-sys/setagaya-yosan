#!/bin/bash
# せたがや 予算・決算まる見え を、このパソコンの中だけで開く。
#   Finder でこのファイルをダブルクリックすると、ブラウザでサイトが開きます。
#   見おわったら、開いたターミナルの窓を閉じてください（サーバーが止まります）。
#   ほかのパソコンやスマホからは見えません（このパソコンの中だけで動きます）。

cd "$(dirname "$0")/site" || { echo "site フォルダが見つかりません"; exit 1; }

PORTS="5183 5184 5185 5186 5187"

# すでに動いていれば、新しく立ち上げずに、そのまま開く
for p in $PORTS; do
  if curl -s --max-time 1 "http://localhost:$p/index.html" | grep -q "予算・決算まる見え"; then
    echo "すでに動いています → http://localhost:$p/"
    open "http://localhost:$p/"
    exit 0
  fi
done

# 空いているポートをさがす（5183 がほかで使われていたら、次の番号へ）
PORT=""
for p in $PORTS; do
  if ! lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then PORT=$p; break; fi
done
if [ -z "$PORT" ]; then
  echo "5183〜5187 のポートがすべて使われています。ほかのアプリを閉じてから、もう一度ためしてください。"
  exit 1
fi

echo "せたがや 予算・決算まる見え を開きます → http://localhost:$PORT/"
echo "見おわったら、この窓を閉じてください。"
(sleep 1; open "http://localhost:$PORT/") &
exec python3 -m http.server "$PORT" --bind 127.0.0.1
