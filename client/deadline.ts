export async function bounded<T>(
  operation: Promise<T>,
  ms = 12000,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Host did not respond in time.")),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
