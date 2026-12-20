import { Hono } from 'hono';
import { HouseholdSettings } from '@wecooked/shared';
import type { AppEnv } from '../env.js';
import { humanOnly, parseBody, requireMember } from '../http.js';
import { calendarOptions, getSettings, householdHolidays, updateSettings } from '../settings/service.js';

export function settingsRoutes() {
  const app = new Hono<AppEnv>();
  app.use(requireMember);

  app.get('/', (c) => c.json(getSettings(c.var.db)));

  app.patch('/', humanOnly, async (c) => {
    const patch = await parseBody(c, HouseholdSettings.partial());
    return c.json(updateSettings(c.var.db, patch));
  });

  app.get('/calendars', (c) => c.json(calendarOptions()));

  app.get('/holidays', (c) => c.json(householdHolidays(c.var.db, c.req.query('from'), c.req.query('to'))));

  return app;
}
