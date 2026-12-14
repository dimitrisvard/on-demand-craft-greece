
import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { 
      hasError: false,
      error: null
    };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Error caught by ErrorBoundary:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="p-6 rounded-[10px] border border-[#FECACA] bg-white text-center">
          <div className="flex flex-col items-center justify-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-[10px] bg-[#FEF2F2] text-[#B91C1C]" aria-hidden="true">
              <AlertTriangle className="h-6 w-6" />
            </span>
            <h3 className="text-lg font-bold text-mh-graphite">Something went wrong</h3>
            <p className="text-sm text-mh-muted mb-3 font-mono [overflow-wrap:anywhere]">
              {this.state.error?.message || "An unexpected error occurred"}
            </p>
            <Button 
              onClick={() => window.location.reload()}
              variant="outline"
            >
              Reload Page
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
