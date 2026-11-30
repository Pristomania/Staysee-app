import * as React from 'react';
import {LoadingNotice} from '../LoadingNotice';
export function BillingCheckNotice(
  { checking, error, onRetry }: {
    checking: boolean;
    error: boolean;
    onRetry: () => void;
  },
) {
  return React.createElement(LoadingNotice, {failed:error,busy:checking,onRetry,
    errorHint:'Если оплата уже прошла, повторять её не нужно.'});
}
