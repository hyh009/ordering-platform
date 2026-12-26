/**
 * The super admin API for eval rules and groups, and drawing goals from them,
 * end to end through the routes. Rules and groups live in an in-memory fake of
 * their repository.
 */

import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import {
  AI_ORDERING_MENU_FIXTURE,
  AI_ORDERING_MODIFIER_FIXTURE,
  AI_ORDERING_PRODUCT_FIXTURE,
  AI_ORDERING_STORE_FIXTURE,
} from '../src/modules/aiOrdering/evaluation/fixture.js';
import { aiOrderingEvalService } from '../src/services/aiOrderingEval.service.js';

import type {
  AiOrderingEvalGroupEntity,
  AiOrderingEvalRuleEntity,
} from '../src/models/aiOrderingEvalRule/model.js';
import type { AiOrderingEvalRuleRepository } from '../src/repositories/aiOrderingEvalRule/repository.js';
import type { AiOrderingEvalGoal } from '@repo/shared';

const mocks = vi.hoisted(() => {
  let rules: AiOrderingEvalRuleEntity[] = [];
  let groups: AiOrderingEvalGroupEntity[] = [];
  let lastId = 0;
  const newId = () => `abcdef${(++lastId).toString(16).padStart(18, '0')}`;
  // As Mongo does, an ObjectId is found whatever its casing.
  const is = (stored: string, asked: string) => stored === asked.toLowerCase();
  const among = (ids: string[], stored: string) =>
    ids.some((id) => is(stored, id));
  const stamps = () => ({
    createdAt: new Date('2026-12-25T00:00:00.000Z'),
    updatedAt: new Date('2026-12-25T00:00:00.000Z'),
  });
  const copy = <T>(value: T): T => structuredClone(value);

  const repository: AiOrderingEvalRuleRepository = {
    async listRules() {
      return copy(rules);
    },
    async findRulesByIds(ids) {
      return copy(rules.filter((rule) => among(ids, rule.id)));
    },
    async createRule(input) {
      const rule = { ...copy(input), id: newId(), ...stamps() };
      rules.push(rule);
      return copy(rule);
    },
    async updateRule(id, input) {
      const rule = rules.find((candidate) => is(candidate.id, id));
      return rule ? copy(Object.assign(rule, copy(input))) : null;
    },
    async deleteRule(id) {
      const before = rules.length;
      rules = rules.filter((rule) => !is(rule.id, id));
      return rules.length < before;
    },
    async listGroups({ storeId }) {
      return copy(
        groups.filter(
          (group) => !storeId || !group.storeId || group.storeId === storeId,
        ),
      );
    },
    async findGroupsByIds(ids) {
      return copy(groups.filter((group) => among(ids, group.id)));
    },
    async findGroupsByRuleId(ruleId) {
      return copy(groups.filter((group) => group.ruleIds.includes(ruleId)));
    },
    async createGroup(input) {
      const group = { ...copy(input), id: newId(), ...stamps() };
      groups.push(group);
      return copy(group);
    },
    async updateGroup(id, input) {
      const index = groups.findIndex((group) => is(group.id, id));

      if (index < 0) {
        return null;
      }

      groups[index] = { ...copy(input), id: groups[index]!.id, ...stamps() };
      return copy(groups[index]!);
    },
    async deleteGroup(id) {
      const before = groups.length;
      groups = groups.filter((group) => !is(group.id, id));
      return groups.length < before;
    },
  };

  return {
    repository,
    findStore: vi.fn(),
    findStores: vi.fn(),
    reset() {
      rules = [];
      groups = [];
    },
    /** As a delete that raced a group save would leave it. */
    dropRule(id: string) {
      rules = rules.filter((rule) => rule.id !== id);
    },
  };
});

vi.mock('@src/repositories/aiOrderingEvalRule/repository', () => ({
  aiOrderingEvalRuleRepository: mocks.repository,
}));

vi.mock('@src/repositories/user/repository', () => ({
  userRepository: {
    async findById(userId: string) {
      return {
        id: userId,
        isSuperAdmin: userId === 'user-super-admin',
        status: 'active',
        tokenVersion: 1,
      };
    },
  },
}));

vi.mock('@src/repositories/store/repository', () => ({
  storeRepository: {
    findById: mocks.findStore,
    findByIds: mocks.findStores,
  },
}));

const app = createApp();
const RULES = '/api/v1/admin/ai-ordering/eval-rules';
const GROUPS = '/api/v1/admin/ai-ordering/eval-groups';
const GOALS = '/api/v1/admin/ai-ordering/eval-goals';
const STORE_ID = AI_ORDERING_STORE_FIXTURE.id;
const OTHER_STORE_ID = 'store-other';
const UNKNOWN_ID = 'f'.repeat(24);

function token(userId: string) {
  return `Bearer ${sign(
    {
      sub: userId,
      isSuperAdmin: userId === 'user-super-admin',
      tokenVersion: 1,
      type: 'access',
    },
    process.env.AUTH_ACCESS_TOKEN_SECRET ?? '',
    { expiresIn: '15m' },
  )}`;
}

type Method = 'get' | 'post' | 'put' | 'delete';

const call = (method: Method, url: string, body?: object) => {
  const pending = request(app)
    [method](url)
    .set('Authorization', token('user-super-admin'));

  return body ? pending.send(body) : pending;
};

const question = {
  name: 'Question mid-order',
  action: { kind: 'instruction', text: '點到一半問價錢' },
};

async function createRule(body: object = question): Promise<string> {
  const response = await call('post', RULES, body);

  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data.rule.id;
}

async function createGroup(body: object): Promise<string> {
  const response = await call('post', GROUPS, body);

  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body.data.group.id;
}

const ids = (items: { id: string }[]) => items.map((item) => item.id);

describe('admin AI ordering eval rules and groups', () => {
  beforeEach(() => {
    mocks.reset();
    mocks.findStore.mockImplementation(async (storeId: string) =>
      [STORE_ID, OTHER_STORE_ID].includes(storeId)
        ? { ...AI_ORDERING_STORE_FIXTURE, id: storeId }
        : null,
    );
    // The other store is gone by the time groups are listed.
    mocks.findStores
      .mockReset()
      .mockImplementation(async (ids: string[]) =>
        ids
          .filter((id) => id === STORE_ID)
          .map(() => AI_ORDERING_STORE_FIXTURE),
      );
    vi.spyOn(aiOrderingEvalService, 'loadStoreSnapshot').mockResolvedValue({
      store: AI_ORDERING_STORE_FIXTURE,
      menu: AI_ORDERING_MENU_FIXTURE,
      products: AI_ORDERING_PRODUCT_FIXTURE,
      modifiers: AI_ORDERING_MODIFIER_FIXTURE,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['get', RULES],
    ['post', RULES],
    ['put', `${RULES}/complete`],
    ['delete', `${RULES}/complete`],
    ['get', GROUPS],
    ['post', GROUPS],
    ['put', `${GROUPS}/orders`],
    ['delete', `${GROUPS}/orders`],
  ] as const)('keeps %s %s for super admins', async (method, url) => {
    const anonymous = await request(app)[method](url);
    const merchant = await request(app)
      [method](url)
      .set('Authorization', token('user-merchant'));

    expect(anonymous.status).toBe(401);
    expect(merchant.status).toBe(403);
  });

  describe('rules', () => {
    it('lists built-in and custom rules, marked apart', async () => {
      const id = await createRule({
        name: '  Drop one  ',
        action: { kind: 'instruction', text: '  拿掉一樣  ' },
      });
      const { body } = await call('get', RULES);

      expect(body.data.rules).toContainEqual({
        id: 'complete',
        name: 'Plain order',
        action: { kind: 'plain' },
        builtIn: true,
      });
      expect(body.data.rules).toContainEqual({
        id,
        name: 'Drop one',
        action: { kind: 'instruction', text: '拿掉一樣' },
        builtIn: false,
      });
    });

    it('replaces and deletes a custom rule', async () => {
      const id = await createRule();
      const updated = await call('put', `${RULES}/${id}`, {
        name: 'Two more',
        action: { kind: 'instruction', text: '加兩份', needsOptions: true },
      });

      expect(updated.body.data.rule).toMatchObject({
        id,
        name: 'Two more',
        action: { text: '加兩份', needsOptions: true },
      });
      expect((await call('delete', `${RULES}/${id}`)).body.data).toEqual({
        id,
      });
      expect((await call('get', RULES)).body.data.rules).not.toContainEqual(
        expect.objectContaining({ id }),
      );
    });

    it('saves a custom order size rule', async () => {
      const action = { kind: 'order_size', min: 1, max: 25 };
      const created = await call('post', RULES, { name: 'Any size', action });

      expect(created.status).toBe(201);
      expect(created.body.data.rule).toMatchObject({ action, builtIn: false });
    });

    it.each([
      { name: '' },
      { name: 'x'.repeat(121) },
      { action: { kind: 'plain' } },
      { action: { kind: 'sold_out' } },
      { action: { kind: 'style', style: 'tone', value: 'brief' } },
      { action: { kind: 'instruction', text: '  ' } },
      { action: { kind: 'instruction', text: 'x'.repeat(501) } },
      { action: { kind: 'instruction', text: 'ok', extra: 1 } },
      { action: { kind: 'order_size', min: 0, max: 2 } },
      { action: { kind: 'order_size', min: 1, max: 26 } },
      { action: { kind: 'order_size', min: 3, max: 2 } },
      { action: { kind: 'order_size', min: 1.5, max: 2 } },
      { action: { kind: 'order_size', min: 1 } },
      { action: { kind: 'order_size', min: 1, max: 2, extra: 1 } },
    ])('refuses %o', async (body) => {
      const response = await call('post', RULES, { ...question, ...body });

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
    });

    it.each(['put', 'delete'] as const)(
      'refuses to %s a built-in rule',
      async (method) => {
        const response = await call(method, `${RULES}/complete`, question);

        expect(response.status).toBe(409);
        expect(response.body.code).toBe('AI_ORDERING_EVAL_BUILT_IN_READ_ONLY');
      },
    );

    it.each([UNKNOWN_ID, 'nope'])('answers 404 for rule %s', async (id) => {
      for (const method of ['put', 'delete'] as const) {
        const response = await call(method, `${RULES}/${id}`, question);

        expect(response.status).toBe(404);
        expect(response.body.code).toBe('AI_ORDERING_EVAL_RULE_NOT_FOUND');
      }
    });

    it('does not delete a rule a group uses, and names the groups', async () => {
      const id = await createRule();
      await createGroup({ name: 'Drinks', ruleIds: [id] });
      await createGroup({ name: 'Mains', ruleIds: [id, 'complete'] });

      const response = await call('delete', `${RULES}/${id}`);

      expect(response.status).toBe(409);
      expect(response.body.code).toBe('AI_ORDERING_EVAL_RULE_IN_USE');
      expect(response.body.message).toContain('Drinks, Mains');
      expect(response.body.details.groups).toHaveLength(2);
    });
  });

  describe('groups', () => {
    it('lists all, or the built-in, shared and one store’s own', async () => {
      const ruleIds = ['complete'];
      const shared = await createGroup({ name: 'Shared', ruleIds });
      const own = await createGroup({
        name: 'Own',
        ruleIds,
        storeId: STORE_ID,
      });
      const other = await createGroup({
        name: 'Other',
        ruleIds,
        storeId: OTHER_STORE_ID,
      });
      const all = (await call('get', GROUPS)).body.data.groups;
      const forStore = (await call('get', `${GROUPS}?storeId=${STORE_ID}`)).body
        .data.groups;

      expect(ids(all)).toEqual(
        expect.arrayContaining(['orders', 'changes', shared, own, other]),
      );
      expect(ids(forStore)).toEqual(
        expect.arrayContaining(['orders', 'changes', shared, own]),
      );
      expect(ids(forStore)).not.toContain(other);
      expect(all).toContainEqual(
        expect.objectContaining({ id: 'orders', builtIn: true }),
      );
      expect(all).toContainEqual({
        id: own,
        name: 'Own',
        ruleIds,
        storeId: STORE_ID,
        storeName: AI_ORDERING_STORE_FIXTURE.profile.displayName,
        organizationId: AI_ORDERING_STORE_FIXTURE.organizationId,
        builtIn: false,
      });
      expect(all).toContainEqual({
        id: other,
        name: 'Other',
        ruleIds,
        storeId: OTHER_STORE_ID,
        builtIn: false,
      });
      expect(mocks.findStores).toHaveBeenNthCalledWith(1, [
        STORE_ID,
        OTHER_STORE_ID,
      ]);
    });

    it('replaces a group, shared when storeId is left out, and deletes it', async () => {
      const id = await createGroup({
        name: 'Own',
        ruleIds: ['complete'],
        storeId: STORE_ID,
      });
      const updated = await call('put', `${GROUPS}/${id}`, {
        name: 'Now shared',
        ruleIds: ['sold_out'],
      });

      expect(updated.body.data.group).toEqual({
        id,
        name: 'Now shared',
        ruleIds: ['sold_out'],
        builtIn: false,
      });
      expect((await call('delete', `${GROUPS}/${id}`)).status).toBe(200);
      expect((await call('delete', `${GROUPS}/${id}`)).status).toBe(404);
    });

    it.each([
      { ruleIds: [] },
      { ruleIds: ['complete', 'complete'] },
      { ruleIds: Array.from({ length: 51 }, (_, index) => `r${index}`) },
      { name: ' ' },
    ])('refuses %o', async (body) => {
      const response = await call('post', GROUPS, {
        name: 'G',
        ruleIds: ['complete'],
        ...body,
      });

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
    });

    it('refuses a rule that does not exist, and a store that does not', async () => {
      const unknownRule = await call('post', GROUPS, {
        name: 'G',
        ruleIds: ['complete', UNKNOWN_ID],
      });
      const unknownStore = await call('post', GROUPS, {
        name: 'G',
        ruleIds: ['complete'],
        storeId: 'store-none',
      });

      expect(unknownRule.status).toBe(400);
      expect(unknownRule.body.code).toBe('AI_ORDERING_EVAL_GROUP_RULE_UNKNOWN');
      expect(unknownStore.status).toBe(404);
      expect(unknownStore.body.code).toBe('STORE_NOT_FOUND');
    });

    it('keeps built-in groups read-only and unknown ones 404', async () => {
      const body = { name: 'G', ruleIds: ['complete'] };

      for (const method of ['put', 'delete'] as const) {
        const builtIn = await call(method, `${GROUPS}/orders`, body);
        const unknown = await call(method, `${GROUPS}/${UNKNOWN_ID}`, body);

        expect(builtIn.status).toBe(409);
        expect(builtIn.body.code).toBe('AI_ORDERING_EVAL_BUILT_IN_READ_ONLY');
        expect(unknown.status).toBe(404);
        expect(unknown.body.code).toBe('AI_ORDERING_EVAL_GROUP_NOT_FOUND');
      }
    });
  });

  describe('ids written in capitals', () => {
    it('does not delete a rule in use', async () => {
      const id = await createRule();
      await createGroup({ name: 'Drinks', ruleIds: [id] });

      const response = await call('delete', `${RULES}/${id.toUpperCase()}`);

      expect(response.status).toBe(409);
      expect(response.body.code).toBe('AI_ORDERING_EVAL_RULE_IN_USE');
    });

    it('stores the canonical id, and counts both casings as one', async () => {
      const id = await createRule();
      const created = await call('post', GROUPS, {
        name: 'G',
        ruleIds: [id.toUpperCase()],
      });
      const twice = await call('post', GROUPS, {
        name: 'G',
        ruleIds: [id, id.toUpperCase()],
      });

      expect(created.body.data.group.ruleIds).toEqual([id]);
      expect(twice.status).toBe(400);
      expect(twice.body.code).toBe('VALIDATION_ERROR');
    });

    it('finds the group and rule it names', async () => {
      const rule = await createRule();
      const group = await createGroup({ name: 'G', ruleIds: [rule] });
      const drawn = await call('post', GOALS, {
        storeId: STORE_ID,
        groupIds: [group.toUpperCase()],
      });
      const updated = await call('put', `${GROUPS}/${group.toUpperCase()}`, {
        name: 'H',
        ruleIds: [rule.toUpperCase()],
      });
      const deleted = await call('delete', `${GROUPS}/${group.toUpperCase()}`);

      expect(ids(drawn.body.data.coverage.rules)).toEqual([rule]);
      expect(updated.body.data.group).toMatchObject({
        id: group,
        ruleIds: [rule],
      });
      expect(deleted.body.data).toEqual({ id: group });
    });
  });

  describe('drawing goals from groups', () => {
    const generate = (body: object = {}) =>
      call('post', GOALS, {
        storeId: STORE_ID,
        ...body,
      });

    const names = (goals: AiOrderingEvalGoal[]) => [
      ...new Set(goals.flatMap((goal) => goal.rules)),
    ];

    it('draws from every built-in group when none is named', async () => {
      const { body } = await generate();

      // Two orders, three sizes, seven instructions and nine styles.
      expect(body.data.coverage.rules).toHaveLength(21);
      expect(body.data.coverage.defaultStyles).toEqual([]);
    });

    it('draws plain orders from no group', async () => {
      const { body } = await generate({ groupIds: [] });

      expect(body.data.goals).toHaveLength(20);
      expect(names(body.data.goals)).toEqual([]);
      expect(body.data.coverage.rules).toEqual([]);
      expect(body.data.coverage.defaultStyles).toHaveLength(4);
    });

    it('pools the rules of the groups, each once, and keeps their names', async () => {
      const rule = await createRule();
      const first = await createGroup({
        name: 'A',
        ruleIds: [rule, 'complete'],
      });
      const second = await createGroup({
        name: 'B',
        ruleIds: [rule, 'sold_out'],
        storeId: STORE_ID,
      });
      const { body } = await generate({ groupIds: [first, second] });

      expect(ids(body.data.coverage.rules)).toEqual([
        rule,
        'complete',
        'sold_out',
      ]);
      expect(names(body.data.goals)).toEqual(
        expect.arrayContaining([question.name, 'Plain order']),
      );
    });

    it('ignores a rule that no longer exists', async () => {
      const rule = await createRule();
      const group = await createGroup({
        name: 'A',
        ruleIds: [rule, 'complete'],
      });
      mocks.dropRule(rule);

      const { body } = await generate({ groupIds: [group] });

      expect(ids(body.data.coverage.rules)).toEqual(['complete']);
    });

    it.each([UNKNOWN_ID, 'nope'])('answers 404 for group %s', async (id) => {
      const response = await generate({ groupIds: ['orders', id] });

      expect(response.status).toBe(404);
      expect(response.body.code).toBe('AI_ORDERING_EVAL_GROUP_NOT_FOUND');
    });

    it('refuses another store’s group', async () => {
      const group = await createGroup({
        name: 'Other',
        ruleIds: ['complete'],
        storeId: OTHER_STORE_ID,
      });
      const response = await generate({ groupIds: [group] });

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('AI_ORDERING_EVAL_GROUP_OTHER_STORE');
    });

    it('refuses a group named twice', async () => {
      const response = await generate({ groupIds: ['orders', 'orders'] });

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
    });
  });
});
