// Catches a crash in one part of the screen and shows a friendly card instead of a white page.
//  - `level="page"`: the rest of the app (header, tab bar) keeps working; "Try again" draws the page again.
//  - `level="app"`: the last line of defence around everything; "Reload" restarts the app.
// A page that could not be downloaded (a new version went live while the old one was open) says so and offers a reload.
// Nothing about the error is sent anywhere or written to the console: the message could contain data from the screen.
import { Component, type ReactNode } from 'react';
import { Icon } from './Icon';

interface Props { children: ReactNode; level?: 'page' | 'app'; resetKey?: string }
interface State { failed: boolean; stale: boolean }
const isChunkError = (e: unknown) => /dynamically imported module|importing a module script|loading chunk|failed to fetch dynamically/i.test(String((e as Error)?.message || e));

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, stale: false };
  static getDerivedStateFromError(e: unknown): State { return { failed: true, stale: isChunkError(e) }; }
  componentDidUpdate(prev: Props) { if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false, stale: false }); }   // moving to another page clears the error
  render() {
    if (!this.state.failed) return this.props.children;
    const app = this.props.level === 'app'; const stale = this.state.stale;
    return (
      <div className={app ? 'eb eb-app' : 'eb'} role="alert">
        <div className="eb-card">
          <span className="eb-ic" aria-hidden="true"><Icon name="warn" size={26} /></span>
          <h2>{stale ? 'A new version is ready' : 'This page hit a problem'}</h2>
          <p>{stale ? 'Reload to get the latest version. Nothing was lost.' : 'Nothing you have saved was lost. You can try again, or go to another tab.'}</p>
          <div className="eb-btns">
            {!stale && !app && <button type="button" className="btn primary" onClick={() => this.setState({ failed: false, stale: false })}><Icon name="refresh" size={16} />Try again</button>}
            <button type="button" className={stale || app ? 'btn primary' : 'btn'} onClick={() => location.reload()}>Reload the app</button>
          </div>
        </div>
      </div>
    );
  }
}
