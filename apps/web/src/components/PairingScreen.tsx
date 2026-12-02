import { useState, type FormEvent } from 'react';

import { extractToken } from '../lib/token';

export function PairingScreen({
  rejected,
  onToken,
}: {
  rejected: boolean;
  onToken: (token: string) => void;
}) {
  const [input, setInput] = useState('');
  const [invalid, setInvalid] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const token = extractToken(input);
    if (!token) {
      setInvalid(true);
      return;
    }
    onToken(token);
  };

  return (
    <div className="app pairing">
      <img className="pairing-logo" src="/logo.svg" alt="" width={88} height={88} />
      <h1>Parear com o PC</h1>
      {rejected ? (
        <p className="pairing-alert">
          O servidor recusou o token salvo. Ele pode ter sido renovado: escaneie o QR code
          de novo.
        </p>
      ) : (
        <p>
          Rode <code>npm start</code> no computador e escaneie o QR code que aparece no
          terminal com a câmera do iPhone.
        </p>
      )}
      <form onSubmit={submit} className="pairing-form">
        <label htmlFor="pair-input">Ou cole aqui o link do terminal</label>
        <input
          id="pair-input"
          type="url"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="http://192.168…/?token=…"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setInvalid(false);
          }}
        />
        {invalid && <span className="pairing-error">Link ou token inválido.</span>}
        <button type="submit" className="primary-button">
          Conectar
        </button>
      </form>
    </div>
  );
}
