import { ErrorHandler, Injectable, inject } from '@angular/core';
import { Metric, onCLS, onINP, onLCP } from 'web-vitals';

@Injectable({ providedIn: 'root' })
export class Telemetry {
  reportError(): void {
    console.error(JSON.stringify({ event: 'frontend_error' }));
  }

  startWebVitals(): void {
    const report = ({ name, value }: Metric) => {
      console.info(JSON.stringify({ event: 'web_vital', name, value }));
    };
    onCLS(report);
    onINP(report);
    onLCP(report);
  }
}

@Injectable()
export class TelemetryErrorHandler implements ErrorHandler {
  private readonly telemetry = inject(Telemetry);

  handleError(): void {
    // Error messages/stacks can contain personal data; emit only an allowlisted code.
    this.telemetry.reportError();
  }
}
