import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.js';
import { waitForService } from './platform/api.js';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
const message = (text: string) => root.render(<main className="welcome-page"><p role="status">{text}</p></main>);

message('Starting YourTR…');
waitForService()
  .then(() => root.render(<React.StrictMode><App /></React.StrictMode>))
  .catch((error) => message(`YourTR could not start. Your saved information has not been deleted. Close the app and open it again. Details: ${String(error)}`));
