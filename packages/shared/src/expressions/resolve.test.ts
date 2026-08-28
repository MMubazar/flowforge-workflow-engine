import { describe, expect, it } from 'vitest';
import {
  ExpressionResolutionError,
  createExpressionScope,
  resolveExpression,
  resolveExpressionRows,
  resolveExpressionToString,
  tryResolveExpression,
} from './resolve';

const scope = createExpressionScope([
  {
    id: 'node-1',
    name: 'Webhook Trigger',
    data: {
      json: {
        name: 'John',
        email: 'john@example.com',
        score: 42,
        active: true,
        nothing: null,
        user: { first: 'Johnny', address: { city: 'Berlin' } },
        tags: ['a', 'b', 'c'],
        items: [{ id: 'i-1' }, { id: 'i-2' }],
        'weird key': 'works',
      },
    },
  },
]);

describe('resolveExpression', () => {
  it('returns non-strings untouched', () => {
    expect(resolveExpression(42, scope)).toBe(42);
    expect(resolveExpression(null, scope)).toBe(null);
    expect(resolveExpression({ a: 1 }, scope)).toEqual({ a: 1 });
  });

  it('returns a plain string untouched', () => {
    expect(resolveExpression('just text', scope)).toBe('just text');
  });

  it('preserves type when the whole string is one expression', () => {
    expect(resolveExpression('{{ $node["Webhook Trigger"].json.score }}', scope)).toBe(42);
    expect(resolveExpression('{{ $node["Webhook Trigger"].json.active }}', scope)).toBe(true);
    expect(resolveExpression('{{ $node["Webhook Trigger"].json.nothing }}', scope)).toBe(null);
    expect(resolveExpression('{{ $node["Webhook Trigger"].json.user }}', scope)).toEqual({
      first: 'Johnny',
      address: { city: 'Berlin' },
    });
  });

  it('interpolates into surrounding text', () => {
    expect(resolveExpression('Hello {{ $node["Webhook Trigger"].json.name }}!', scope)).toBe(
      'Hello John!',
    );
  });

  it('interpolates several expressions in one string', () => {
    expect(
      resolveExpression(
        '{{ $node["Webhook Trigger"].json.name }} <{{ $node["Webhook Trigger"].json.email }}>',
        scope,
      ),
    ).toBe('John <john@example.com>');
  });

  it('coerces types sensibly when interpolating', () => {
    expect(resolveExpression('score={{ $node["Webhook Trigger"].json.score }}', scope)).toBe(
      'score=42',
    );
    // null becomes empty rather than the string "null".
    expect(resolveExpression('[{{ $node["Webhook Trigger"].json.nothing }}]', scope)).toBe('[]');
    expect(resolveExpression('{{ $node["Webhook Trigger"].json.tags }} end', scope)).toBe(
      '["a","b","c"] end',
    );
  });

  it('walks nested paths', () => {
    expect(
      resolveExpression('{{ $node["Webhook Trigger"].json.user.address.city }}', scope),
    ).toBe('Berlin');
  });

  it('supports array indexes and quoted keys', () => {
    expect(resolveExpression('{{ $node["Webhook Trigger"].json.tags[1] }}', scope)).toBe('b');
    expect(resolveExpression('{{ $node["Webhook Trigger"].json.items[0].id }}', scope)).toBe('i-1');
    expect(resolveExpression('{{ $node["Webhook Trigger"].json["weird key"] }}', scope)).toBe(
      'works',
    );
  });

  it('accepts single quotes around the node name', () => {
    expect(resolveExpression("{{ $node['Webhook Trigger'].json.name }}", scope)).toBe('John');
  });

  it('tolerates surrounding whitespace', () => {
    expect(resolveExpression('  {{   $node["Webhook Trigger"].json.name   }}  ', scope)).toBe(
      'John',
    );
  });

  it('resolves a node by id as well as by name', () => {
    expect(resolveExpression('{{ $node["node-1"].json.name }}', scope)).toBe('John');
  });

  describe('errors', () => {
    it('names the available nodes for an unknown reference', () => {
      expect(() => resolveExpression('{{ $node["Nope"].json.a }}', scope)).toThrow(
        /Unknown node reference "Nope".*Webhook Trigger/s,
      );
    });

    it('lists available keys for a missing field', () => {
      expect(() => resolveExpression('{{ $node["Webhook Trigger"].json.missing }}', scope))
        .toThrow(/has no value at "json.missing".*available keys/s);
    });

    it('explains a path that walks into a non-object', () => {
      expect(() =>
        resolveExpression('{{ $node["Webhook Trigger"].json.name.deeper }}', scope),
      ).toThrow(/is not an object/);
    });

    it('rejects an index on a non-array', () => {
      expect(() => resolveExpression('{{ $node["Webhook Trigger"].json.user[0] }}', scope)).toThrow(
        /is not an array/,
      );
    });

    it('reports an out-of-range index with the length', () => {
      expect(() => resolveExpression('{{ $node["Webhook Trigger"].json.tags[9] }}', scope)).toThrow(
        /out of range.*length 3/s,
      );
    });

    it('requires the .json prefix', () => {
      expect(() => resolveExpression('{{ $node["Webhook Trigger"].name }}', scope)).toThrow(
        /must access node data through "\.json"/,
      );
    });

    it('rejects anything that is not a node reference — there is no eval', () => {
      expect(() => resolveExpression('{{ 1 + 1 }}', scope)).toThrow(/Unsupported expression/);
      expect(() => resolveExpression('{{ process.env.SECRET }}', scope)).toThrow(
        /Unsupported expression/,
      );
      expect(() => resolveExpression('{{ $node["Webhook Trigger"].json.name.toUpperCase() }}', scope))
        .toThrow();
    });

    it('rejects an empty expression', () => {
      expect(() => resolveExpression('{{ }}', scope)).toThrow(/Empty expression/);
    });

    it('rejects a malformed path', () => {
      expect(() => resolveExpression('{{ $node["Webhook Trigger"].json. }}', scope)).toThrow(
        /expected a property name/,
      );
      expect(() => resolveExpression('{{ $node["Webhook Trigger"].json.tags[x] }}', scope)).toThrow(
        /only numeric indexes or quoted keys/,
      );
    });

    it('throws ExpressionResolutionError, so callers can classify it', () => {
      expect(() => resolveExpression('{{ $node["Nope"].json.a }}', scope)).toThrow(
        ExpressionResolutionError,
      );
    });

    it('reports the missing node when nothing has run yet', () => {
      const empty = createExpressionScope([]);
      expect(() => resolveExpression('{{ $node["A"].json.b }}', empty)).toThrow(
        /no upstream node has produced data yet/,
      );
    });
  });
});

describe('resolveExpressionToString', () => {
  it('always returns a string', () => {
    expect(resolveExpressionToString('{{ $node["Webhook Trigger"].json.score }}', scope)).toBe('42');
  });
});

describe('resolveExpressionRows', () => {
  it('resolves each value and keeps the keys', () => {
    expect(
      resolveExpressionRows(
        [
          { key: 'email', value: '{{ $node["Webhook Trigger"].json.email }}' },
          { key: 'source', value: 'website' },
        ],
        scope,
      ),
    ).toEqual({ email: 'john@example.com', source: 'website' });
  });

  it('lets a later row with the same key win', () => {
    expect(
      resolveExpressionRows(
        [
          { key: 'a', value: 'first' },
          { key: 'a', value: 'second' },
        ],
        scope,
      ),
    ).toEqual({ a: 'second' });
  });
});

describe('tryResolveExpression', () => {
  it('reports a failure instead of throwing, for the editor preview', () => {
    const result = tryResolveExpression('{{ $node["Nope"].json.a }}', scope);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/Unknown node reference/);
  });

  it('returns the value on success', () => {
    const result = tryResolveExpression('{{ $node["Webhook Trigger"].json.name }}', scope);
    expect(result).toEqual({ ok: true, value: 'John' });
  });
});
