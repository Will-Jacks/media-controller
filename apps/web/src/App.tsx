import { useCallback, useState } from 'react';

import { PairingScreen } from './components/PairingScreen';
import { Player } from './components/Player';
import { clearToken, loadToken, saveToken } from './lib/token';

export function App() {
  const [token, setToken] = useState(loadToken);
  const [rejected, setRejected] = useState(false);

  const onUnauthorized = useCallback(() => {
    clearToken();
    setRejected(true);
    setToken(null);
  }, []);

  if (!token) {
    return (
      <PairingScreen
        rejected={rejected}
        onToken={(t) => {
          saveToken(t);
          setRejected(false);
          setToken(t);
        }}
      />
    );
  }

  // `key` recria a conexão se o token mudar.
  return <Player key={token} token={token} onUnauthorized={onUnauthorized} />;
}
