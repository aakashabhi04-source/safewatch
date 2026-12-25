import { Component, type ReactNode } from "react";

/** Shows a readable message instead of a blank page if something crashes. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center">
        <div className="max-w-sm">
          <h1 className="mb-2 text-2xl font-bold text-[#0f4c5c]">Something went wrong</h1>
          <p className="mb-4 text-muted-foreground">{this.state.error.message}</p>
          <button className="min-h-11 rounded-lg bg-primary px-5 font-semibold text-white" onClick={() => location.reload()}>Reload SafeWatch</button>
        </div>
      </div>
    );
  }
}
