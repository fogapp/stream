# typed: strict
# frozen_string_literal: true

# A film's or show's trailer (PROPOSAL §7.1–7.2): the YouTube video TMDB
# names as its official trailer, fetched into storage by FetchTrailerJob.
# Only a ready one is ever offered.
class Trailer < ApplicationRecord
  # Written, never read: dropped once no replica can still be writing it.
  self.ignored_columns += %w[fetched_at]

  extend T::Sig
  include HouseholdScoped

  class State < T::Enum
    include ApplicationEnum
    enums do
      Queued = new("queued")
      Ready = new("ready")
      Failed = new("failed")
    end
  end

  MAX_ATTEMPTS = 3

  belongs_to :owner, polymorphic: true

  attribute :state, State

  after_destroy_commit :remove_file

  # In `cache`: a trailer can always be fetched again.
  sig { returns(Pathname) }
  def self.root
    StreamPaths.cache.join("trailers")
  end

  # Where trailers were kept before they moved to `cache`; what is still
  # there is read from there until RelocateDerivedFilesJob carries it over.
  sig { returns(Pathname) }
  def self.legacy_root
    StreamPaths.storage.join("trailers")
  end

  sig { returns(Pathname) }
  def path
    current = self.class.root.join("#{id}.mp4")
    legacy = self.class.legacy_root.join("#{id}.mp4")
    !current.file? && legacy.file? ? legacy : current
  end

  sig { returns(T::Boolean) }
  def ready? = state_enum == State::Ready && path.file?

  private

  sig { void }
  def remove_file
    FileUtils.rm_f([ self.class.root.join("#{id}.mp4"), self.class.legacy_root.join("#{id}.mp4") ])
  end
end
