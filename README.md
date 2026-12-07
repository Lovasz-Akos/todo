# Todo

A self-hosted to-do app with My Day, groups, lists, steps, stars and due dates. It's for anyone whose daily to-do list lived in a certain big-company app and who would rather it lived on their own server. No account to sign in to, and nothing goes to anyone else's cloud.

## Run it

```yaml
services:
  todo:
    image: ghcr.io/lovasz-akos/todo:latest
    restart: unless-stopped
    ports:
      - "${TODO_PORT:-8080}:8080"
    volumes:
      - todo-data:/data

volumes:
  todo-data:
```

### Dockge

1. Create a new stack and paste the compose above. It's also in [deploy/compose.yaml](deploy/compose.yaml).
2. Deploy it, then point your reverse proxy at port 8080.
3. To update, press **Update**. It pulls the latest image, and your data stays in the `todo-data` volume.

There are no user accounts yet, so keep it behind a VPN or your LAN.

## Install as an app

It's a PWA. Open your instance in Chrome or Edge and choose **Install** on Windows or **Add to Home screen** on Android. Installing needs HTTPS, which a reverse proxy such as Caddy gives you. Once installed on Windows, the taskbar icon shows how many My Day tasks are left.

## Built with

TypeScript · Node · Fastify · SQLite · React · Vite · Docker

## License

[GPL-3.0](LICENSE)
