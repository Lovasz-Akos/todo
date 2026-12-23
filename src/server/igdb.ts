import { HttpError } from './repo.ts';

interface Game {
  id: number;
  name: string;
  alternative_names?: { name: string }[];
  total_rating_count?: number;
  first_release_date?: number;
}

interface TimeToBeat {
  game_id: number;
  hastily?: number;
  normally?: number;
  completely?: number;
}

interface Match {
  game: Game;
  exact: boolean;
  coverage: number;
}

const ROMAN = ['', '', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi'];
const FILLER = new Set(['the', 'a', 'an', 'of', 'and']);
// IGDB allows 4 requests per second.
const SPACING_MS = 260;
const TIMEOUT_MS = 10_000;

const clean = (title: string) => title.replace(/[™®©"\\]/g, ' ').replace(/\s+/g, ' ').trim();

function words(title: string): string[] {
  const all = clean(title)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/['’]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => (ROMAN.indexOf(w) > 1 ? String(ROMAN.indexOf(w)) : w));
  const significant = all.filter((w) => !FILLER.has(w));
  return significant.length ? significant : all;
}

const swapNumerals = (title: string) =>
  clean(title)
    .split(' ')
    .map((w) => {
      const roman = ROMAN.indexOf(w.toLowerCase());
      if (roman > 1) return String(roman);
      return (/^\d+$/.test(w) && ROMAN[Number(w)]?.toUpperCase()) || w;
    })
    .join(' ');

function compare(title: string, name: string): Omit<Match, 'game'> | null {
  const wanted = words(title);
  const found = words(name);
  if (wanted.join(' ') === found.join(' ')) return { exact: true, coverage: 1 };
  // A number in the title picks out one entry of a series, so it has to be there.
  if (wanted.some((w) => /^\d+$/.test(w) && !found.includes(w))) return null;
  if (wanted.every((w) => found.includes(w))) return { exact: false, coverage: 1 };
  const coverage = found.length / wanted.length;
  if (found.length > 1 && coverage >= 0.7 && found.every((w) => wanted.includes(w))) return { exact: false, coverage };
  return null;
}

export function rankMatches(title: string, games: Game[]): Match[] {
  const matches: Match[] = [];
  for (const game of games) {
    const best = [game.name, ...(game.alternative_names ?? []).map((a) => a.name)]
      .map((name) => compare(title, name))
      .filter((m) => m !== null)
      .sort((a, b) => Number(b.exact) - Number(a.exact) || b.coverage - a.coverage)[0];
    if (best) matches.push({ game, ...best });
  }
  return matches.sort(
    (a, b) =>
      Number(b.exact) - Number(a.exact) ||
      b.coverage - a.coverage ||
      (b.game.total_rating_count ?? 0) - (a.game.total_rating_count ?? 0),
  );
}

export function formatHours(seconds: number | undefined): string {
  if (!seconds) return 'N/A';
  const halves = Math.max(1, Math.round(seconds / 1800));
  return `${Math.floor(halves / 2) || ''}${halves % 2 ? '½' : ''} ${halves <= 2 ? 'hr' : 'hrs'}`;
}

export class Igdb {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private token: { value: string; expires: number } | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(clientId: string, clientSecret: string) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
  }

  async lengthNote(title: string): Promise<string> {
    const matches = await this.search(title);
    if (!matches.length) throw new HttpError(404, `No close match for "${title}" on IGDB`);

    // Several games can share a name, so among exact matches take one that has times.
    const candidates = matches[0].exact ? matches.filter((m) => m.exact) : [matches[0]];
    const ids = candidates.map((m) => m.game.id).join(',');
    const times = await this.query<TimeToBeat>('game_time_to_beats', `fields game_id,hastily,normally,completely; where game_id = (${ids}); limit 50;`);
    const { game } = candidates.find((m) => times.some((t) => t.game_id === m.game.id)) ?? candidates[0];
    const time = times.find((t) => t.game_id === game.id);
    const year = game.first_release_date ? `, ${new Date(game.first_release_date * 1000).getUTCFullYear()}` : '';
    return [
      `Main Story: ${formatHours(time?.hastily)}`,
      `Main + Extras: ${formatHours(time?.normally)}`,
      `Completionist: ${formatHours(time?.completely)}`,
      `(IGDB: ${game.name}${year})`,
    ].join('\n');
  }

  private async search(title: string): Promise<Match[]> {
    for (const term of new Set([clean(title), swapNumerals(title)])) {
      if (!term) continue;
      const games = await this.query<Game>(
        'games',
        `search "${term}"; fields name,alternative_names.name,total_rating_count,first_release_date; where version_parent = null; limit 50;`,
      );
      const matches = rankMatches(title, games);
      if (matches.length) return matches;
    }
    return [];
  }

  private query<T>(endpoint: string, body: string): Promise<T[]> {
    const run = this.queue.then(() => this.send<T>(endpoint, body));
    this.queue = run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, SPACING_MS)));
    return run;
  }

  private async send<T>(endpoint: string, body: string, retry = true): Promise<T[]> {
    const res = await this.fetch(`https://api.igdb.com/v4/${endpoint}`, {
      method: 'POST',
      headers: { 'Client-ID': this.clientId, Authorization: `Bearer ${await this.accessToken()}`, Accept: 'application/json' },
      body,
    });
    if (res.status === 401 && retry) {
      this.token = null;
      return this.send(endpoint, body, false);
    }
    if (!res.ok) throw new HttpError(502, `IGDB answered with an error (${res.status})`);
    return (await res.json()) as T[];
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expires > Date.now()) return this.token.value;
    const res = await this.fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, grant_type: 'client_credentials' }),
    });
    if (!res.ok) throw new HttpError(502, 'Twitch rejected the IGDB client ID or secret');
    const { access_token, expires_in } = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: access_token, expires: Date.now() + (expires_in - 60) * 1000 };
    return access_token;
  }

  private async fetch(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new HttpError(502, "Couldn't reach IGDB");
    }
  }
}
