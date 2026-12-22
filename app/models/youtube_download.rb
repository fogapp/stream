# typed: strict
# frozen_string_literal: true

# One video Stream means to fetch from YouTube (PROPOSAL §5.4), and how it
# went. The row outlives the file: "removed" is what retention deleted, so
# a later poll never fetches it again. A `kept` row is one someone marked
# to keep, and the keep-last rule passes it by. A `by_hand` row is one
# someone asked for — pasted, or fetched again — and the channel's rules
# don't refuse it. `polled` is whether the channel's own poll has got as far
# as this video: a poll stops at the newest one it has, and a video fetched
# some other way says nothing about the older ones it hasn't looked at.
class YoutubeDownload < ApplicationRecord
  extend T::Sig
  include HouseholdScoped

  class State < T::Enum
    include ApplicationEnum
    enums do
      Queued = new("queued")
      Downloading = new("downloading")
      Done = new("done")
      # Refused by a rule (a Short, a livestream, too old): not an error.
      Skipped = new("skipped")
      Failed = new("failed")
      # Deleted by the channel's keep-last rule.
      Removed = new("removed")
    end
  end

  # Who asked for it: the channel's own poll, a person with a link, or a
  # creator it was found for (PROPOSAL §5.6), whose disk budget looks after
  # it instead of the channel's keep-last rule.
  class Source < T::Enum
    include ApplicationEnum
    enums do
      Channel = new("channel")
      Hand = new("hand")
      Creator = new("creator")
    end
  end

  MAX_ATTEMPTS = 3

  belongs_to :channel
  # Whose disk budget it counts towards.
  belongs_to :creator, optional: true

  attribute :state, State
  attribute :source, Source

  # The channel's rules (no livestreams, nothing older than a date) are for
  # what its poll fetches, not for what someone chose.
  sig { returns(T::Boolean) }
  def by_the_channels_rules? = !by_hand && source_enum == Source::Channel

  # Not while it's on its way.
  sig { returns(T::Boolean) }
  def can_fetch_again? = ![ State::Queued, State::Downloading ].include?(state_enum)

  # Someone asked for it again: queued afresh, over the file already there,
  # whatever the channel's rules say.
  sig { params(kept: T::Boolean).void }
  def fetch_again!(kept: self.kept)
    update!(state: State::Queued.serialize, attempts: 0, last_error: nil, reason: nil, by_hand: true, kept: kept)
    DownloadVideoJob.perform_later(id)
  end
end
