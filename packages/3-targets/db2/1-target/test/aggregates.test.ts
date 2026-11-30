import type { AggregateOutputCodec } from '@internal/framework-components/components';
import { buildSqlAggregateDescriptorRegistry } from '@internal/sql-relational-core/aggregate-descriptor-registry';
import { buildCodecDescriptorRegistry } from '@internal/sql-relational-core/codec-descriptor-registry';
import { describe, expect, it } from 'vitest';
import { db2AggregateDescriptors } from '../src/core/aggregates';
import { db2CodecDescriptors } from '../src/core/codecs';

const registry = buildCodecDescriptorRegistry(db2CodecDescriptors);

const outputCodecId = (output: AggregateOutputCodec): string => {
  if (output.kind !== 'codec') {
    throw new Error('a non-nullable aggregate row names its result codec outright');
  }
  return output.codecId;
};

describe('db2 aggregate descriptors', () => {
  it('compose with the db2 codec set without ambiguity or a missing result codec', () => {
    expect(() =>
      buildSqlAggregateDescriptorRegistry(db2AggregateDescriptors, registry),
    ).not.toThrow();
  });

  it('resolves each operation over the codecs Db2 can aggregate', () => {
    const aggregates = buildSqlAggregateDescriptorRegistry(db2AggregateDescriptors, registry);
    const resolve = (operation: string, codecId: string) =>
      aggregates.resolve(operation, { codecId })?.output.codecId;

    expect(resolve('count', 'db2/varchar@1')).toBe('db2/integer@1');
    expect(resolve('countBigInt', 'db2/clob@1')).toBe('db2/bigint@1');
    expect(resolve('sum', 'db2/integer@1')).toBe('db2/integer@1');
    expect(resolve('sumBigInt', 'db2/smallint@1')).toBe('db2/bigint@1');
    expect(resolve('sum', 'db2/decimal@1')).toBe('db2/decimal@1');
    expect(resolve('sum', 'db2/real@1')).toBe('db2/double@1');
    expect(resolve('avg', 'db2/integer@1')).toBe('db2/double@1');
    expect(resolve('avg', 'db2/decimal@1')).toBe('db2/decimal@1');
    expect(resolve('min', 'db2/varchar@1')).toBe('db2/varchar@1');
    expect(resolve('max', 'db2/timestamp@1')).toBe('db2/timestamp@1');
    expect(resolve('min', 'db2/boolean@1')).toBe('db2/boolean@1');
  });

  it('declines pairs Db2 refuses: sum over text, and min/max over a CLOB or BLOB', () => {
    const aggregates = buildSqlAggregateDescriptorRegistry(db2AggregateDescriptors, registry);
    expect(aggregates.resolve('sum', { codecId: 'db2/varchar@1' })).toBeUndefined();
    expect(aggregates.resolve('avg', { codecId: 'db2/date@1' })).toBeUndefined();
    expect(aggregates.resolve('min', { codecId: 'db2/clob@1' })).toBeUndefined();
    expect(aggregates.resolve('max', { codecId: 'db2/blob@1' })).toBeUndefined();
  });

  it('reads every declared empty result with the fromWire of the codec its row names', async () => {
    const answers = await Promise.all(
      db2AggregateDescriptors.flatMap((row) => {
        if (row.nullable) return [];
        const descriptor = registry.descriptorFor(outputCodecId(row.output));
        if (descriptor === undefined) throw new Error('result codec is not registered');
        const codec = descriptor.factory(undefined)({ name: 'empty-result' });
        return [codec.fromWire(row.emptyResultWire, {}).then((empty) => [row.operation, empty])];
      }),
    );
    expect(answers).toEqual([
      ['count', 0],
      ['countBigInt', 0n],
    ]);
  });
});
