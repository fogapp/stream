# typed: strict
# frozen_string_literal: true

# A video on YouTube a creator was found in (PROPOSAL §5.6): what it is to
# them, how sure that is, and why. Nothing of it is on disk; a Video is.
class CreatorVideo < ApplicationRecord
  extend T::Sig
  include HouseholdScoped

  belongs_to :creator
  belongs_to :creator_channel, inverse_of: :videos

  attribute :role, Creators::Role
  attribute :model_role, Creators::Role, allow_nil: true
  attribute :hidden_by, CreatorModel::Kind, allow_nil: true

  validates :title, presence: true

  # Nobody has set it aside, nor its channel, nor has a model trained on
  # what they said.
  scope :offered, -> {
    where(ignored: false, hidden_by: nil).where(creator_channel_id: CreatorChannel.unscoped.where.not(rule: CreatorChannel::Rule::Ignore.serialize).select(:id))
  }
  scope :set_aside, -> {
    where(ignored: true).or(where.not(hidden_by: nil)).or(where(creator_channel_id: CreatorChannel.unscoped.where(rule: CreatorChannel::Rule::Ignore.serialize).select(:id)))
  }

  # Between sure and no: waiting for a person, or the household's models.
  scope :unsure, -> { where(score: Creators::Evidence::UNSURE...Creators::Evidence::SURE) }

  sig { returns(Creators::Evidence::Item) }
  def as_item
    channel = T.must(creator_channel)
    Creators::Evidence::Item.new(title: title, channel_id: channel.youtube_id, channel_title: channel.title, description: description, duration: duration)
  end
end
