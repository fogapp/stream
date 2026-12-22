# typed: strict
# frozen_string_literal: true

module Creators
  # Follows the person someone picked (PROPOSAL §5.6). Their channels are
  # written down at once, so the page has something on it, and a job finds
  # out the rest.
  module Adder
    extend T::Sig

    class Refused < StandardError; end

    sig { params(household: Household, name: String, wikidata_id: T.nilable(String), channel_ids: T::Array[String]).returns(Creator) }
    def self.call(household, name:, wikidata_id: nil, channel_ids: [])
      channels = channel_ids.grep(Youtube::Urls::CHANNEL_ID).uniq
      wikidata_id = nil unless wikidata_id&.match?(Wikidata::ID)
      raise Refused, "Pick who it is, or paste a link to their channel" if wikidata_id.nil? && channels.empty?

      refuse_known(household, wikidata_id, channels)
      creator = Creator.transaction do
        Creator.create!(household: household, name: name.squish.truncate(200), wikidata_id: wikidata_id).tap do |made|
          source = wikidata_id ? CreatorFact::Source::Wikidata : CreatorFact::Source::Person
          facts = Facts.new(made, source, nil)
          channels.each { |id| facts.put(CreatorFact::Kind::Channel, id, id, url: Youtube::Urls.channel_url(id)) }
        end
      end
      IdentifyCreatorJob.perform_later(creator.id)
      creator
    end

    sig { params(household: Household, wikidata_id: T.nilable(String), channels: T::Array[String]).void }
    def self.refuse_known(household, wikidata_id, channels)
      known = Creator.unscoped.where(household_id: household.id)
      same = (known.find_by(wikidata_id: wikidata_id) if wikidata_id) ||
             known.joins(:facts).find_by(creator_facts: { kind: CreatorFact::Kind::Channel.serialize, key: channels, hidden: false })
      raise Refused, "#{same.name} is already here" if same
    end
    private_class_method :refuse_known
  end
end
