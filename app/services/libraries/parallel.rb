# typed: strict
# frozen_string_literal: true

module Libraries
  # Filesystem lookups a few at a time. A stat over the NAS is a round trip
  # that leaves the CPU idle, and a library is thousands of them: one after
  # another they were most of a scan's time (Glass, 2026-10-22: p95 26 s,
  # 85% of it in File.stat; 2026-11-24: ScanLibraryJob p95 125 s).
  module Parallel
    extend T::Sig

    # How many lookups are in flight at once: enough to hide the share's
    # latency, few enough not to swamp it.
    AT_ONCE = 8

    # `items` mapped AT_ONCE at a time, in order. The block must not touch
    # shared state: return what it found and let the caller apply it.
    sig do
      type_parameters(:In, :Out)
        .params(items: T::Array[T.type_parameter(:In)], blk: T.proc.params(item: T.type_parameter(:In)).returns(T.type_parameter(:Out)))
        .returns(T::Array[T.type_parameter(:Out)])
    end
    def self.map(items, &blk)
      return items.map(&blk) if items.size < 2

      slices = items.each_slice((items.size / AT_ONCE.to_f).ceil).to_a
      slices.map { |slice| Thread.new { slice.map(&blk) } }.flat_map(&:value)
    end
  end
end
