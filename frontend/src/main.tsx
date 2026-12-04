import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { HOSTED_WORKSPACE } from './api/client';
import './index.css';
import DemoApp from './DemoApp';

const showDemo = import.meta.env.VITE_RECORDED_DEMO === '1' ||
  (HOSTED_WORKSPACE && new URLSearchParams(window.location.search).get('demo') === '1');
const Workspace = showDemo ? DemoApp : App;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Workspace />
  </React.StrictMode>
);
