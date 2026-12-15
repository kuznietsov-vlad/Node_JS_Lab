import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  computeShares,
  isSplitType,
  largestRemainder,
  type Share,
  type SplitType,
  splitEvenly,
} from '../../src/modules/expenses/index.ts';
import {
  DomainError,
  type DomainErrorCode,
  money,
  type UserId,
} from '../../src/modules/shared/index.ts';

/**
 * Unit-тести модуля `expenses/split.ts` — усі гілки (рішення студента: модуль з усією
 * математикою грошей). Кожна помилка перевіряється за кодом І текстом: текст бачить клієнт API.
 */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as UserId;
const [A, B, C] = [id(1), id(2), id(3)];

const fails = (fn: () => unknown, code: DomainErrorCode, message: RegExp) =>
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof DomainError, `очікувався DomainError, отримано ${String(error)}`);
    assert.equal(error.code, code);
    assert.match(error.message, message);
    return true;
  });

const amounts = (shares: readonly Share[]) => shares.map((s) => s.amount);
const total = (shares: readonly Share[]) => shares.reduce((sum, s) => sum + s.amount, 0);

describe('splitEvenly', () => {
  test('порожній список → invalid_input', () => {
    fails(() => splitEvenly(money(100), []), 'invalid_input', /at least one participant required/);
  });

  test('повтор учасника → invalid_input', () => {
    fails(() => splitEvenly(money(100), [A, B, A]), 'invalid_input', /must not contain duplicates/);
  });

  test('ділиться без залишку', () => {
    assert.deepEqual(amounts(splitEvenly(money(900), [A, B, C])), [300, 300, 300]);
  });

  test('залишок — першим за userId, а не за порядком у запиті', () => {
    const shares = splitEvenly(money(1001), [C, A, B]);
    assert.deepEqual(
      shares.map((s) => [s.userId, s.amount]),
      [
        [A, 334],
        [B, 334],
        [C, 333],
      ],
    );
  });

  test('сума менша за кількість учасників — нульові частки дозволені (Q2)', () => {
    assert.deepEqual(amounts(splitEvenly(money(2), [A, B, C])), [1, 1, 0]);
  });

  test('один учасник отримує всю суму', () => {
    assert.deepEqual(amounts(splitEvenly(money(777), [B])), [777]);
  });
});

describe('largestRemainder (Q3)', () => {
  test('зайва копійка — найбільшому дробовому хвосту, а не найбільшій частці', () => {
    // 10.6 і 20.4: хвіст 0.6 > 0.4 → копійка першому, хоча другий має більшу частку
    assert.deepEqual(
      amounts(
        largestRemainder(money(31), [
          { userId: A, weight: 10.6 },
          { userId: B, weight: 20.4 },
        ]),
      ),
      [11, 20],
    );
  });

  test('рівні хвости — раніше в списку, а не за userId', () => {
    assert.deepEqual(
      largestRemainder(money(101), [
        { userId: C, weight: 1 },
        { userId: A, weight: 1 },
        { userId: B, weight: 1 },
      ]).map((s) => [s.userId, s.amount]),
      [
        [C, 34],
        [A, 34],
        [B, 33],
      ],
    );
  });

  test('копійки не роздаються зверх залишку; нульова вага → 0', () => {
    assert.deepEqual(
      amounts(
        largestRemainder(money(100), [
          { userId: A, weight: 1 },
          { userId: B, weight: 0 },
          { userId: C, weight: 1 },
        ]),
      ),
      [50, 0, 50],
    );
  });

  test('ділиться націло — бонусів немає', () => {
    assert.deepEqual(
      amounts(
        largestRemainder(money(90), [
          { userId: A, weight: 2 },
          { userId: B, weight: 1 },
        ]),
      ),
      [60, 30],
    );
  });
});

describe('computeShares — equal', () => {
  test('participants не масив або порожній → invalid_input', () => {
    for (const participants of [undefined, 'A', {}, []]) {
      fails(
        () => computeShares(money(100), 'equal', { participants }),
        'invalid_input',
        /"participants" must be a non-empty array/,
      );
    }
  });

  test('некоректний UUID учасника → invalid_input з індексом', () => {
    fails(
      () => computeShares(money(100), 'equal', { participants: [A, 'nope'] }),
      'invalid_input',
      /participants\[1\]/,
    );
  });

  test('коректний вхід → поділ порівну', () => {
    assert.deepEqual(amounts(computeShares(money(10), 'equal', { participants: [A, B] })), [5, 5]);
  });
});

describe('computeShares — спільна валідація splits', () => {
  for (const type of ['exact', 'percent', 'shares'] as const) {
    test(`${type}: splits відсутні, не масив чи порожні → invalid_input`, () => {
      for (const splits of [undefined, 'x', {}, []]) {
        fails(
          () => computeShares(money(100), type, { splits }),
          'invalid_input',
          /"splits" must be a non-empty array/,
        );
      }
    });

    test(`${type}: повтор учасника → invalid_input`, () => {
      const item = { userId: A, amount: 50, percent: 50, weight: 1 };
      fails(
        () => computeShares(money(100), type, { splits: [item, item] }),
        'invalid_input',
        /duplicates/,
      );
    });

    test(`${type}: елемент не об'єкт або без UUID → invalid_input`, () => {
      fails(
        () => computeShares(money(100), type, { splits: [42] }),
        'invalid_input',
        /JSON object/,
      );
      fails(
        () => computeShares(money(100), type, { splits: [{ userId: 'x' }] }),
        'invalid_input',
        /"userId" must be a UUID/,
      );
    });
  }

  test('рівно 100 елементів — дозволено, 101 — ні', () => {
    const splits = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ userId: id(i + 1), amount: 1 }));
    assert.equal(computeShares(money(100), 'exact', { splits: splits(100) }).length, 100);
    fails(
      () => computeShares(money(101), 'exact', { splits: splits(101) }),
      'invalid_input',
      /at most 100 items/,
    );
  });
});

describe('computeShares — exact', () => {
  test("сума не ціле невід'ємне число → invalid_amount", () => {
    for (const amount of ['50', 1.5, -1, Number.MAX_SAFE_INTEGER + 1, undefined]) {
      fails(
        () => computeShares(money(100), 'exact', { splits: [{ userId: A, amount }] }),
        'invalid_amount',
        /"splits\[\]\.amount" must be a non-negative integer/,
      );
    }
  });

  test('Σ часток ≠ сума → invalid_amount з обома числами', () => {
    fails(
      () => computeShares(money(100), 'exact', { splits: [{ userId: A, amount: 99 }] }),
      'invalid_amount',
      /sum of splits \(99\) must equal amount \(100\)/,
    );
  });

  test('нульова частка дозволена; порядок як у запиті', () => {
    assert.deepEqual(
      computeShares(money(100), 'exact', {
        splits: [
          { userId: B, amount: 100 },
          { userId: A, amount: 0 },
        ],
      }).map((s) => [s.userId, s.amount]),
      [
        [B, 100],
        [A, 0],
      ],
    );
  });
});

describe('computeShares — percent', () => {
  test('відсоток не скінченне число → invalid_input', () => {
    for (const percent of ['50', Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
      fails(
        () => computeShares(money(100), 'percent', { splits: [{ userId: A, percent }] }),
        'invalid_input',
        /"splits\[\]\.percent" must be a number/,
      );
    }
  });

  test("від'ємний відсоток → invalid_amount", () => {
    fails(
      () =>
        computeShares(money(100), 'percent', {
          splits: [
            { userId: A, percent: 110 },
            { userId: B, percent: -10 },
          ],
        }),
      'invalid_amount',
      /"percent" must be >= 0/,
    );
  });

  test('Σ відсотків ≠ 100 → invalid_amount з фактичною сумою', () => {
    fails(
      () => computeShares(money(100), 'percent', { splits: [{ userId: A, percent: 99.5 }] }),
      'invalid_amount',
      /exactly 100, got 99.5/,
    );
  });

  test('похибка плаваючої коми не відхиляє 33.33 + 33.33 + 33.34; нульовий відсоток дозволено', () => {
    const shares = computeShares(money(100), 'percent', {
      splits: [
        { userId: A, percent: 33.33 },
        { userId: B, percent: 33.33 },
        { userId: C, percent: 33.34 },
      ],
    });
    assert.deepEqual(amounts(shares), [33, 33, 34]);
    assert.deepEqual(
      amounts(
        computeShares(money(100), 'percent', {
          splits: [
            { userId: A, percent: 100 },
            { userId: B, percent: 0 },
          ],
        }),
      ),
      [100, 0],
    );
  });
});

describe('computeShares — shares', () => {
  test('вага не скінченне число → invalid_input', () => {
    fails(
      () => computeShares(money(100), 'shares', { splits: [{ userId: A, weight: 'x' }] }),
      'invalid_input',
      /"splits\[\]\.weight" must be a number/,
    );
  });

  test("від'ємна вага → invalid_amount", () => {
    fails(
      () =>
        computeShares(money(100), 'shares', {
          splits: [
            { userId: A, weight: 2 },
            { userId: B, weight: -1 },
          ],
        }),
      'invalid_amount',
      /"weight" must be >= 0/,
    );
  });

  test('усі ваги нульові → invalid_amount (а не ділення на нуль)', () => {
    fails(
      () =>
        computeShares(money(100), 'shares', {
          splits: [
            { userId: A, weight: 0 },
            { userId: B, weight: 0 },
          ],
        }),
      'invalid_amount',
      /sum of weights must be > 0/,
    );
  });

  test('пропорційно вагам; нульова вага поруч із додатною дозволена', () => {
    assert.deepEqual(
      amounts(
        computeShares(money(100), 'shares', {
          splits: [
            { userId: A, weight: 3 },
            { userId: B, weight: 1 },
            { userId: C, weight: 0 },
          ],
        }),
      ),
      [75, 25, 0],
    );
  });
});

describe('isSplitType', () => {
  test('приймає рівно 4 типи', () => {
    for (const t of ['equal', 'exact', 'percent', 'shares']) assert.equal(isSplitType(t), true, t);
    for (const t of ['EQUAL', 'ratio', '', undefined, null, 1])
      assert.equal(isSplitType(t), false, String(t));
  });
});

describe('інваріант Σ часток = сума (властивість)', () => {
  // Детермінований генератор: тест відтворюваний, без зовнішніх бібліотек.
  let seed = 42;
  const rand = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed % max;
  };

  test('500 випадкових витрат усіх типів: Σ = сума, усі частки ≥ 0 і цілі', () => {
    for (let i = 0; i < 500; i += 1) {
      const n = 1 + rand(7);
      const amount = money(1 + rand(1_000_000));
      const users = Array.from({ length: n }, (_, k) => id(k + 1));
      const types: SplitType[] = ['equal', 'percent', 'shares'];
      const type = types[rand(types.length)] as SplitType;
      const body =
        type === 'equal'
          ? { participants: users }
          : type === 'shares'
            ? { splits: users.map((userId) => ({ userId, weight: 1 + rand(10) })) }
            : {
                splits: users.map((userId, k) => ({
                  userId,
                  percent: k === 0 ? 100 - (n - 1) * 5 : 5,
                })),
              };
      const shares = computeShares(amount, type, body);
      assert.equal(total(shares), amount, `${type} ${amount}/${n}`);
      assert.ok(shares.every((s) => Number.isInteger(s.amount) && s.amount >= 0));
    }
  });
});
