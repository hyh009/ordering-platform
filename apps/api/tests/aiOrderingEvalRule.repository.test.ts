import { beforeEach, describe, expect, it, vi } from 'vitest';

const rules = { find: vi.fn(), findByIdAndUpdate: vi.fn() };
const groups = { find: vi.fn(), findByIdAndUpdate: vi.fn() };

vi.mock('@src/models/aiOrderingEvalRule/mongo', () => ({
  AiOrderingEvalRuleMongoModel: rules,
  AiOrderingEvalGroupMongoModel: groups,
}));

const { aiOrderingEvalRuleMongoRepository: repository } =
  await import('../src/repositories/aiOrderingEvalRule/mongo.repository.js');

const ID = 'a'.repeat(24);
const stamps = { createdAt: new Date(), updatedAt: new Date() };

/** A Mongoose query that resolves to `result` however it is chained. */
function query(result: unknown) {
  const chain = {
    sort: () => chain,
    lean: () => chain,
    exec: async () => result,
  };

  return chain;
}

describe('AI ordering eval rule repository', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    rules.find.mockReturnValue(query([]));
    groups.find.mockReturnValue(query([]));
  });

  it('never sends Mongo an id that is not one of its own', async () => {
    await repository.findRulesByIds(['complete', ID, 'x'.repeat(12)]);

    expect(rules.find).toHaveBeenCalledWith({ _id: { $in: [ID] } });
    await expect(
      repository.updateRule('nope', {
        name: 'n',
        action: { kind: 'instruction', text: 'ask a question' },
      }),
    ).resolves.toBeNull();
    await expect(repository.deleteGroup('nope')).resolves.toBe(false);
    expect(rules.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('lists a store’s groups with the shared ones', async () => {
    await repository.listGroups({ storeId: 'store-1' });
    await repository.listGroups({});

    expect(groups.find).toHaveBeenNthCalledWith(1, {
      storeId: { $in: ['store-1', null] },
    });
    expect(groups.find).toHaveBeenNthCalledWith(2, {});
  });

  it('removes the store when a group is replaced without one', async () => {
    groups.findByIdAndUpdate.mockReturnValue(
      query({ _id: ID, name: 'g', ruleIds: ['complete'], ...stamps }),
    );

    await expect(
      repository.updateGroup(ID, { name: 'g', ruleIds: ['complete'] }),
    ).resolves.toEqual({
      id: ID,
      name: 'g',
      ruleIds: ['complete'],
      ...stamps,
    });
    expect(groups.findByIdAndUpdate).toHaveBeenCalledWith(
      ID,
      { $set: { name: 'g', ruleIds: ['complete'] }, $unset: { storeId: 1 } },
      { new: true, runValidators: true },
    );
  });
});
