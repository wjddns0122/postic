// tsc 검사용 최소 Deno 선언 (실행 환경은 Supabase Edge Runtime)
declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};
