# typed: strict
# frozen_string_literal: true

# Carries trailers, trickplay sheets and old backup staging from `storage`
# to `cache` (Media::Relocation), a time budget at a time. Hourly until
# there is nothing left to carry, then a quick look that finds nothing.
class RelocateDerivedFilesJob < ApplicationJob
  extend T::Sig

  queue_as :default
  limits_concurrency to: 1, key: -> { "relocate_derived_files" }

  sig { void }
  def perform
    result = Media::Relocation.call
    return if result.moved.zero?

    Activity.record(source: "library", event: "derived_files.relocated",
      summary: "Moved #{result.moved} trailer#{result.moved == 1 ? '' : 's'} and thumbnail folders to the cache" +
        (result.done ? "" : "; the rest follow in the next hour"))
  end
end
