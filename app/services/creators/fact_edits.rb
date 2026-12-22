# typed: strict
# frozen_string_literal: true

module Creators
  # A person's own say about a creator (PROPOSAL §5.6).
  class FactEdits
    extend T::Sig

    class Refused < StandardError; end

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
    end

    sig { params(given: T::Hash[String, T.untyped]).returns(CreatorFact) }
    def add(given)
      kind = CreatorFact::Kind.try_deserialize(given["kind"].to_s) || raise(Refused, "Say what kind of thing it is")
      value = given["value"].to_s.squish
      raise Refused, "Write something first" if value.empty?

      case kind
      when CreatorFact::Kind::Alias then save(kind, value.downcase, value, data: { "namesakes" => 1 })
      when CreatorFact::Kind::Channel then add_channel(value)
      when CreatorFact::Kind::Link then add_link(value, CreatorFact::Platform.try_deserialize(given["platform"].to_s))
      when CreatorFact::Kind::Detail
        label = given["label"].to_s.squish.presence || raise(Refused, "Give it a name, like Born or Based in")
        save(kind, label.parameterize.presence || label, value, label: label)
      when CreatorFact::Kind::Article
        url = web_url(given["url"].to_s)
        save(kind, url, value, url: url, label: URI.parse(url).host.to_s.delete_prefix("www."))
      else T.absurd(kind)
      end
    end

    sig { params(fact: CreatorFact, given: T::Hash[String, T.untyped]).returns(CreatorFact) }
    def change(fact, given)
      changes = given.transform_values { |value| value.to_s.squish.presence }
      raise Refused, "Write something, or hide it instead" if changes.key?("value") && changes["value"].nil?

      if fact.kind_enum == CreatorFact::Kind::Channel && changes.any?
        raise Refused, "Hide this channel and add the right one"
      end
      if fact.kind_enum == CreatorFact::Kind::Link && changes["value"]
        changes["url"] ||= fact.platform_enum&.url_for(changes["value"].to_s) || web_url(changes["value"].to_s)
      end
      # Renamed, nobody has counted who else goes by it; a person vouches.
      fact.data = fact.data.merge("namesakes" => 1) if fact.kind_enum == CreatorFact::Kind::Alias && changes["value"]
      fact.edited = true if changes.any?
      fact.update!(changes)
      fact
    end

    private

    # One already there, hidden or found by a source, becomes theirs.
    sig do
      params(kind: CreatorFact::Kind, key: String, value: String, url: T.nilable(String), label: T.nilable(String),
        platform: T.nilable(CreatorFact::Platform), data: T::Hash[String, T.untyped]).returns(CreatorFact)
    end
    def save(kind, key, value, url: nil, label: nil, platform: nil, data: {})
      fact = @creator.facts.find_or_initialize_by(kind: kind.serialize, key: key)
      fact.assign_attributes(household_id: @creator.household_id, value: value.truncate(250), url: url, label: label,
        platform: platform&.serialize, source: CreatorFact::Source::Person.serialize, source_url: nil, data: fact.data.merge(data),
        edited: true, hidden: false)
      fact.save!
      fact
    end

    sig { params(text: String).returns(CreatorFact) }
    def add_channel(text)
      parsed = Youtube::Urls.parse(text.start_with?("@") ? "youtube.com/#{text}" : text)
      raise Refused, "Paste the channel's link, like youtube.com/@name" unless parsed.kind == Youtube::Urls::Kind::Channel

      info = Youtube::Resolver.resolve(parsed).channel || raise(Refused, "YouTube didn't say which channel that is")
      save(CreatorFact::Kind::Channel, info.youtube_id, info.title, url: Youtube::Urls.channel_url(info.youtube_id),
        data: { "handle" => info.handle, "avatar_url" => info.avatar_url }.compact)
    end

    # A platform and an account name, or a link pasted whole.
    sig { params(text: String, platform: T.nilable(CreatorFact::Platform)).returns(CreatorFact) }
    def add_link(text, platform)
      name = text.delete_prefix("@").delete_prefix("r/")
      url = platform&.url_for(name)
      if url && platform
        return save(CreatorFact::Kind::Link, "#{platform.serialize}:#{name.downcase}", name, url: url, platform: platform)
      end

      url = web_url(text)
      platform ||= CreatorFact::Platform::Website
      save(CreatorFact::Kind::Link, "#{platform.serialize}:#{url.downcase}", url.sub(%r{\Ahttps?://(www\.)?}i, "").chomp("/"), url: url, platform: platform)
    end

    sig { params(text: String).returns(String) }
    def web_url(text)
      url = text.match?(%r{\Ahttps?://}i) ? text : "https://#{text}"
      uri = URI.parse(url)
      raise Refused, "That isn't a link" unless uri.is_a?(URI::HTTP) && uri.host.to_s.include?(".")

      url
    rescue URI::InvalidURIError
      raise Refused, "That isn't a link"
    end
  end
end
