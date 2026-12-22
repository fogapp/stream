# typed: strict
# frozen_string_literal: true

module Creators
  # What one source says about a creator, written so that a person's word
  # stands (PROPOSAL §5.6): a fact they corrected or hid is left as it is,
  # and `finish` takes away what this source said before and doesn't now.
  class Facts
    extend T::Sig

    sig { params(creator: Creator, source: CreatorFact::Source, source_url: T.nilable(String)).void }
    def initialize(creator, source, source_url)
      @creator = creator
      @source = source
      @source_url = source_url
      @said = T.let([], T::Array[String])
    end

    sig do
      params(kind: CreatorFact::Kind, key: String, value: String, url: T.nilable(String), label: T.nilable(String),
        platform: T.nilable(CreatorFact::Platform), data: T::Hash[String, T.untyped], position: Integer).void
    end
    def put(kind, key, value, url: nil, label: nil, platform: nil, data: {}, position: 0)
      fact = @creator.facts.find_or_initialize_by(kind: kind.serialize, key: key)
      # Said first by another source, it stays that source's.
      return if fact.persisted? && fact.source_enum != @source

      fact.assign_attributes(household_id: @creator.household_id, source: @source.serialize)
      unless fact.edited
        fact.assign_attributes(value: value.truncate(250), url: url, label: label, platform: platform&.serialize, position: position,
          source_url: @source_url || url, data: fact.data.merge(data))
      end
      fact.save!
      @said << fact.id
    end

    sig { void }
    def finish
      @creator.facts.where(source: @source.serialize, edited: false, hidden: false).where.not(id: @said).delete_all
    end
  end
end
