import { createApp } from './app/server.ts';

const port = Number(process.env.PORT ?? 3000);

createApp().listen(port, () => {
  process.stdout.write(`dilymo listening on http://localhost:${port}\n`);
});
