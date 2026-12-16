import { useEffect, useRef, useState } from 'react';
import { start } from './scene.js';
import { LANGS } from './languages.js';

export default function App() {
  const mount = useRef(), sent = useRef(), lang = useRef(), api = useRef();
  const [status, setStatus] = useState('Loading…');
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let dead = false;
    start(mount.current, {
      onStatus: setStatus,
      onReady: (n) => setTotal(n),
      onCount: (a, b) => {
        sent.current.textContent = a.toLocaleString();
        lang.current.textContent = b;
      },
    }).then((a) => (dead ? a.dispose() : (api.current = a)));
    return () => { dead = true; api.current?.dispose(); };
  }, []);

  return (
    <>
      <div className="stage" ref={mount} />
      <div className="hud">
        <small>sentences</small>
        <div><b ref={sent}>0</b><span>/ {total.toLocaleString()}</span></div>
        <small>languages</small>
        <div><b ref={lang}>0</b><span>/ {LANGS.length}</span></div>
      </div>
      <div className="status">{status}</div>
      <div className="caption">pov: i wrote “i love you” {total ? total.toLocaleString() : '…'} times in {LANGS.length} languages</div>
      <button onClick={() => api.current?.replay()}>↻ Replay</button>
    </>
  );
}
