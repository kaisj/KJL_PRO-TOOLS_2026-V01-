export const getErrorMessage = (error: unknown, fallback = 'Erreur inconnue'): string => {
  if (error instanceof Error) {
    return error.message || fallback;
  }
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
  }
  if (typeof error === 'string' && error.trim()) {
    return error;
  }
  return fallback;
};

export const getErrorName = (error: unknown): string => {
  if (error && typeof error === 'object' && 'name' in error) {
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string') {
      return name;
    }
  }
  return '';
};

export const getErrorStatus = (error: unknown): number => {
  if (error && typeof error === 'object') {
    const { status, code } = error as { status?: unknown; code?: unknown };
    return Number(status ?? code ?? 0);
  }
  return 0;
};
