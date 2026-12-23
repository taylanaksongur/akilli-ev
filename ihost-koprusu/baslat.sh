#!/bin/sh
# iHost köprüsünün ilk adımı: asıl başlatma dosyasını aksi.systems'ten alır ve çalıştırır.
# İnternet ya da site yoksa /data'daki son sağlam kopyayla açılır. Bu dosyanın değişmesi gerekmez.
mkdir -p /data
if wget -qO /data/b.yeni "https://aksi.systems/akilli-ev/ihost-koprusu/baslat.sh" && sh -n /data/b.yeni && grep -q kopru.js /data/b.yeni; then
  mv /data/b.yeni /data/b.sh
else
  echo "baslat.sh indirilemedi; son kopya kullanılıyor"
fi
exec sh /data/b.sh
