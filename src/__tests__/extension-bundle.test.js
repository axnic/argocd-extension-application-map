const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const React = require('react');
const ReactDOM = require('react-dom');
const { act, cleanup, render, screen } = require('@testing-library/react');

describe('Argo CD extension bundle', () => {
  let directory;
  let bundle;
  let source;

  beforeAll(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'application-map-bundle-'));
    execFileSync(process.execPath, [
      require.resolve('webpack-cli/bin/cli.js'),
      '--config',
      path.resolve(__dirname, '../../webpack.config.js'),
      '--output-path',
      directory,
    ], { env: { ...process.env, NODE_ENV: 'production' }, stdio: 'pipe' });
    bundle = fs.readFileSync(path.join(directory, 'extension-application-map.js'), 'utf8');
  }, 60000);

  afterAll(() => {
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
  });

  afterEach(() => {
    cleanup();
    delete window.React;
    delete window.ReactDOM;
    delete window.ReactJSXRuntime;
    delete window.extensionsAPI;
    delete window.EventSource;
  });

  test('registers and renders streamed applications using the host React runtime', async () => {
    window.React = React;
    window.ReactDOM = ReactDOM;
    window.ReactJSXRuntime = require('react/jsx-runtime');
    window.extensionsAPI = { registerSystemLevelExtension: jest.fn() };
    window.EventSource = class {
      constructor() { source = this; }
      close() {}
    };
    window.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };

    window.eval(bundle);
    expect(window.extensionsAPI.registerSystemLevelExtension).toHaveBeenCalledWith(
      expect.any(Function), 'Application Map', '/map', expect.any(String)
    );
    const Extension = window.extensionsAPI.registerSystemLevelExtension.mock.calls[0][0];
    render(React.createElement(Extension));
    expect(screen.getByText('No applications available to you just yet')).toBeInTheDocument();

    await act(async () => {
      source.onopen();
      source.onmessage({ data: JSON.stringify({
        result: {
          type: 'ADDED',
          application: {
            kind: 'Application',
            metadata: { name: 'sample', namespace: 'argocd' },
            status: { health: { status: 'Healthy' }, sync: { status: 'Synced' }, resources: [] },
          },
        },
      }) });
    });
    expect(await screen.findByText('argocd/sample')).toBeInTheDocument();
  });
});
