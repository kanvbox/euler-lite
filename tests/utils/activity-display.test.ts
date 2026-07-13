import { describe, expect, it } from 'vitest'
import type { Address } from 'viem'
import {
  enrichActivityAssetForDisplay,
  formatActivityAssetAmount,
  formatActivityAssetUsd,
  formatActivityEventLabel,
  formatActivityTimestamp,
  formatActivityValuation,
  getAccountActivityFilterOptions,
  getActivityAssetAddressLabel,
  getActivityAssetLabel,
  getActivityChangeEntries,
  getActivityParticipants,
  getVaultActivityFilterOptions,
  isActivityScopeUnsupported,
  resolveActivityFilterCategories,
  resolveActivityVaultDisplay,
} from '~/utils/activity-display'
import { isVaultBorrowable } from '~/utils/vault/classification'

const ASSET = '0x0000000000000000000000000000000000000001' as const
const VAULT = '0x0000000000000000000000000000000000000002' as const
const SHARES = '0x0000000000000000000000000000000000000003' as const
const OTHER_VAULT = '0x0000000000000000000000000000000000000004' as const

describe('activity display helpers', () => {
  it('returns the six portfolio account category filters in display order', () => {
    expect(getAccountActivityFilterOptions()).toEqual([
      { value: 'lending', label: 'Lending', categories: ['lending'] },
      { value: 'borrowing', label: 'Borrowing', categories: ['borrowing'] },
      { value: 'swaps', label: 'Swaps', categories: ['swaps'] },
      { value: 'liquidations', label: 'Liquidations', categories: ['liquidations'] },
      { value: 'account', label: 'Account', categories: ['account'] },
      { value: 'rewards', label: 'Rewards', categories: ['rewards'] },
    ])
  })

  it('returns vault-specific category filters with category-accurate labels', () => {
    expect(getVaultActivityFilterOptions('evk')).toEqual([
      { value: 'lending-borrowing', label: 'Lending and borrowing', categories: ['lending', 'borrowing'] },
      { value: 'governance', label: 'Governance', categories: ['governance'] },
      { value: 'liquidations', label: 'Liquidations', categories: ['liquidations'] },
    ])
    expect(getVaultActivityFilterOptions('earn')).toEqual([
      { value: 'lending', label: 'Lending', categories: ['lending'] },
      { value: 'governance', label: 'Governance', categories: ['governance'] },
    ])
    expect(getVaultActivityFilterOptions('securitize')).toEqual([
      { value: 'lending', label: 'Lending', categories: ['lending'] },
      { value: 'governance', label: 'Governance', categories: ['governance'] },
    ])

    const options = getVaultActivityFilterOptions('evk')
    expect(resolveActivityFilterCategories(options, [])).toEqual([
      'borrowing',
      'governance',
      'lending',
      'liquidations',
    ])
    expect(resolveActivityFilterCategories(options, ['lending-borrowing'])).toEqual([
      'borrowing',
      'lending',
    ])
  })

  it('keeps historical borrowing filters for a currently non-borrowable EVK', () => {
    expect(isVaultBorrowable({ isBorrowable: false, totalBorrowed: 0n })).toBe(false)

    expect(resolveActivityFilterCategories(getVaultActivityFilterOptions('evk'), [])).toEqual([
      'borrowing',
      'governance',
      'lending',
      'liquidations',
    ])
  })

  it('distinguishes same-token account activity from different markets', () => {
    const getVaultMetadata = (address: Address) => ({
      asset: { address: ASSET, name: 'USD Coin', symbol: 'USDC', decimals: 6 },
      shares: {
        address,
        name: 'Euler USDC',
        symbol: 'eUSDC',
        decimals: 18,
      },
    })

    const firstMarket = resolveActivityVaultDisplay(VAULT, getVaultMetadata)
    const secondMarket = resolveActivityVaultDisplay(OTHER_VAULT, getVaultMetadata)

    expect(firstMarket).toMatchObject({
      name: 'Euler USDC',
      addressLabel: '0x0000...0002',
    })
    expect(secondMarket).toMatchObject({
      name: 'Euler USDC',
      addressLabel: '0x0000...0004',
    })
    expect(firstMarket?.addressLabel).not.toBe(secondMarket?.addressLabel)
  })

  it('falls back to a shortened market address when registry metadata is unavailable', () => {
    expect(resolveActivityVaultDisplay(VAULT, () => undefined)).toEqual({
      address: VAULT,
      addressLabel: '0x0000...0002',
    })
    expect(resolveActivityVaultDisplay(undefined, () => undefined)).toBeNull()
  })

  it('treats only explicit-All unsupported coverage as scope-wide', () => {
    expect(isActivityScopeUnsupported('unsupported', [])).toBe(true)
    expect(isActivityScopeUnsupported('unsupported', ['governance'])).toBe(false)
    expect(isActivityScopeUnsupported('partial', [])).toBe(false)
  })

  it('uses normalized labels and titleizes fallback event types', () => {
    expect(formatActivityEventLabel({ label: 'Borrowed USDC', type: 'borrow' })).toBe('Borrowed USDC')
    expect(formatActivityEventLabel({ type: 'set_supply_cap' })).toBe('Set supply cap')
  })

  it('formats normalized and raw asset amounts without inventing USD values', () => {
    expect(formatActivityAssetAmount({ kind: 'assets', address: ASSET, amountRaw: '1234500000', amount: '1234.5', symbol: 'USDC' })).toBe('1,234.50 USDC')
    expect(formatActivityAssetAmount({ kind: 'assets', address: ASSET, amountRaw: '1500000', decimals: 6, symbol: 'USDC' })).toBe('1.5 USDC')
    expect(formatActivityAssetAmount({ kind: 'assets', amountRaw: '1500000' })).toBe('Raw: 1,500,000')
    expect(formatActivityAssetUsd({ kind: 'assets', amountRaw: '1', amountUsd: '1234.5' })).toBe('$1.23K')
    expect(formatActivityAssetUsd({ kind: 'assets', amountRaw: '1' })).toBeNull()
    expect(formatActivityValuation({ status: 'unavailable', reason: 'No historical price' })).toBe('USD value unavailable')
    expect(formatActivityValuation({ status: 'partial', amountUsd: '1234.5' })).toBe('$1.23K (partial)')
  })

  it('enriches raw amounts from registry metadata without overriding source fields', () => {
    const getVaultMetadata = (address: string) => address.toLowerCase() === VAULT.toLowerCase()
      ? {
          asset: { address: ASSET, symbol: 'USDC', decimals: 6 },
          shares: { address: SHARES, symbol: 'eUSDC', decimals: 18 },
        }
      : undefined

    expect(enrichActivityAssetForDisplay(
      { kind: 'assets', amountRaw: '1500000' },
      { category: 'lending', vault: VAULT },
      getVaultMetadata,
    )).toEqual({
      kind: 'assets',
      amountRaw: '1500000',
      address: ASSET,
      symbol: 'USDC',
      decimals: 6,
    })

    expect(enrichActivityAssetForDisplay(
      { kind: 'shares', amountRaw: '1', address: VAULT, symbol: 'Source shares' },
      { category: 'lending', vault: VAULT },
      getVaultMetadata,
    )).toEqual({
      kind: 'shares',
      amountRaw: '1',
      address: VAULT,
      symbol: 'Source shares',
      decimals: 18,
    })

    const unpriced = enrichActivityAssetForDisplay(
      { kind: 'assets', amountRaw: '1500000' },
      { category: 'lending', vault: VAULT },
      getVaultMetadata,
    )
    expect(unpriced.amountUsd).toBeUndefined()
  })

  it('formats all governance changes and category-specific liquidation details', () => {
    expect(getActivityChangeEntries({
      fields: {
        supply_cap: '2000',
        is_allocator: true,
        queue: ['one', 'two'],
      },
    })).toEqual([
      { field: 'supply_cap', label: 'Supply cap', value: '2000' },
      { field: 'is_allocator', label: 'Is allocator', value: 'Enabled' },
      { field: 'queue', label: 'Queue', value: 'one, two' },
    ])
    expect(getActivityAssetLabel('assets', 'liquidations')).toBe('Debt repaid')
    expect(getActivityAssetLabel('collateral', 'liquidations')).toBe('Collateral seized')
    expect(getActivityAssetAddressLabel('assets', 'liquidations')).toBe('Debt vault')
    expect(getActivityAssetAddressLabel('collateral', 'liquidations')).toBe('Collateral vault')

    expect(getActivityParticipants({
      category: 'liquidations',
      actor: ASSET,
      counterparty: '0x0000000000000000000000000000000000000002',
    })).toEqual([
      { label: 'Liquidator', address: ASSET },
      { label: 'Violator', address: '0x0000000000000000000000000000000000000002' },
    ])
  })

  it('formats timestamps', () => {
    expect(formatActivityTimestamp('not-a-date')).toBe('-')
    expect(formatActivityTimestamp('2026-07-13T10:30:00.000Z')).toContain('13 Jul 2026')
  })
})
