# typed: strict
# frozen_string_literal: true

# A person whose videos the household wants, whichever channels they're on
# (PROPOSAL §5.6). Not a Person, who is TMDB's: this one was found on
# Wikidata, the web and YouTube, and confirmed by whoever added them. A
# field someone edited is locked (LockedFields).
class Creator < ApplicationRecord
  extend T::Sig
  include HouseholdScoped
  include LockedFields

  has_many :facts, -> { order(:position, :created_at) }, class_name: "CreatorFact", dependent: :delete_all, inverse_of: :creator
  has_many :channels, class_name: "CreatorChannel", dependent: :destroy
  has_many :videos, class_name: "CreatorVideo", dependent: :delete_all
  has_many :verdicts, class_name: "CreatorVerdict", dependent: :delete_all
  has_one :voice, class_name: "CreatorVoice", dependent: :delete
  has_many :comparisons, class_name: "CreatorComparison", dependent: :delete_all
  has_many :models, class_name: "CreatorModel", dependent: :delete_all
  has_many :downloads, class_name: "YoutubeDownload", dependent: :nullify
  has_many :follows, class_name: "CreatorFollow", dependent: :delete_all
  has_many :artworks, as: :owner, dependent: :destroy

  validates :name, presence: true, length: { maximum: 200 }
  validates :disk_budget_gb, numericality: { only_integer: true, in: 1..100_000 }

  # Who the evidence looks for, from every fact nobody has hidden.
  sig { returns(Creators::Subject) }
  def as_subject
    shown = facts.reject(&:hidden).group_by(&:kind_enum)
    aliases = shown.fetch(CreatorFact::Kind::Alias, [])
    links = shown.fetch(CreatorFact::Kind::Link, [])
    channels = shown.fetch(CreatorFact::Kind::Channel, [])
    on = ->(platform) { links.select { |link| link.platform_enum == platform } }
    names = aliases.map { |fact| Creators::Subject::Name.new(text: fact.value, namesakes: fact.namesakes) }
    names.unshift(Creators::Subject::Name.new(text: name, namesakes: CreatorFact::UNKNOWN_NAMESAKES)) if aliases.none? { |fact| fact.value.casecmp?(name) }
    Creators::Subject.new(
      names: Creators::Subject.telling(name, names), channel_ids: channels.to_set(&:key),
      handles: channels.filter_map { |fact| fact.data["handle"].to_s.delete_prefix("@").presence },
      accounts: on.call(CreatorFact::Platform::Twitch).map { |fact| "twitch.tv/#{fact.value}" },
      mentions: on.call(CreatorFact::Platform::X).map(&:value), topics: topics.to_set
    )
  end
end
