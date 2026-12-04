import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import DemoApp from './DemoApp';

const Workspace = import.meta.env.VITE_RECORDED_DEMO === '1' ? DemoApp : App;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Workspace />
  </React.StrictMode>
);
