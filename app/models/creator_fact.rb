# typed: strict
# frozen_string_literal: true

# One thing known about a creator, and where it came from (PROPOSAL §5.6):
# a name they go by, a channel of theirs, an account elsewhere, a detail,
# something written about them. `key` is what makes it that fact, so a
# refresh finds it again. An `edited` one was corrected or added by a
# person, a `hidden` one taken away by them, and a refresh leaves both.
class CreatorFact < ApplicationRecord
  extend T::Sig
  include HouseholdScoped

  class Kind < T::Enum
    include ApplicationEnum
    enums do
      Alias = new("alias")
      # A YouTube channel of their own; the key is its id.
      Channel = new("channel")
      Link = new("link")
      Detail = new("detail")
      Article = new("article")
    end
  end

  class Platform < T::Enum
    extend T::Sig
    include ApplicationEnum

    enums do
      Twitch = new("twitch")
      X = new("x")
      Bluesky = new("bluesky")
      Tiktok = new("tiktok")
      Instagram = new("instagram")
      Subreddit = new("subreddit")
      Fandom = new("fandom")
      Wikipedia = new("wikipedia")
      Website = new("website")
    end

    # Their page there, for an account name; nil where a name isn't enough.
    sig { params(name: String).returns(T.nilable(String)) }
    def url_for(name)
      return nil unless name.match?(ACCOUNT)

      case self
      when Twitch then "https://www.twitch.tv/#{name}"
      when X then "https://x.com/#{name}"
      when Bluesky then "https://bsky.app/profile/#{name}"
      when Tiktok then "https://www.tiktok.com/@#{name}"
      when Instagram then "https://www.instagram.com/#{name}/"
      when Subreddit then "https://www.reddit.com/r/#{name}/"
      when Fandom, Wikipedia, Website then nil
      else T.absurd(self)
      end
    end
  end

  class Source < T::Enum
    include ApplicationEnum
    enums do
      Wikidata = new("wikidata")
      Youtube = new("youtube")
      Web = new("web")
      Person = new("person")
    end
  end

  ACCOUNT = /\A[\w.\-]{1,100}\z/
  # A name nobody has counted is taken for one many people have, until it is.
  UNKNOWN_NAMESAKES = 99

  belongs_to :creator

  attribute :kind, Kind
  attribute :platform, Platform, allow_nil: true
  attribute :source, Source

  validates :key, :value, presence: true
  # Drawn as a link: nothing a browser would run.
  validates :url, :source_url, format: { with: %r{\Ahttps?://[^\s]+\z}i, message: "must start with http:// or https://" }, allow_nil: true

  sig { returns(Integer) }
  def namesakes = data["namesakes"]&.to_i || UNKNOWN_NAMESAKES
end
