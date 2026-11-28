// ws_server_test.rb için Node istemcisi: yankı testleri.
const url = process.argv[2];
const ws = new WebSocket(url);
const big = 'ğ'.repeat(70000) + 'son';
const results = [];
ws.onopen = () => { ws.send('merhaba'); ws.send(big); };
ws.onmessage = (ev) => {
  results.push(ev.data);
  if (results.length === 3) {
    const ok = results[0] === 'hoş geldin' && results[1] === 'merhaba' && results[2] === big;
    console.log(ok ? 'OK' : 'FAIL ' + results.map((r) => r.length).join(','));
    ws.close(1000);
  }
};
ws.onclose = () => process.exit(0);
ws.onerror = (e) => { console.log('ERR', e.message); process.exit(1); };
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 5000);
