# typed: strict
# frozen_string_literal: true

module Creators
  # Who a creator appears with and what they play or talk about (PROPOSAL
  # §5.6), counted from what was found: accounts that descriptions credit
  # beside theirs, and what their own titles keep naming.
  class Surroundings
    extend T::Sig

    # Linked by address: a bare @name could be anyone's on any site.
    TWITCH = %r{twitch\.tv/([A-Za-z0-9_]{3,30})}i
    YOUTUBE = %r{youtube\.com/@([A-Za-z0-9_][\w.-]{2,29})}i
    # Pages there that aren't anybody's.
    NOT_PEOPLE = T.let(%w[videos directory subs team clip].to_set.freeze, T::Set[String])
    # In brackets, but only what sort of video it is.
    NOT_TOPICS = /\b(?:official|video|audio|lyrics?|extra|misc\w*|live|full|part|ep(?:isode)?|vod|ft|feat|with|new|re-?upload)\b/i
    # "Playing God (Isaac)" says which game.
    IN_BRACKETS = /[(\[]([^()\[\]]{3,40})[)\]]/
    MOST = 12

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
      @subject = T.let(creator.as_subject, Subject)
    end

    sig { returns(T::Hash[String, T.untyped]) }
    def call = { "people" => people, "topics" => topics }

    # Words their own titles lean on, for telling them from a namesake.
    sig { params(titles: T::Array[String]).returns(T::Array[String]) }
    def words(titles) = Subject.topics_from(titles, names: @subject.names.map(&:text)).to_a.sort.first(40)

    private

    sig { returns(T::Array[T::Hash[String, T.untyped]]) }
    def people
      counts = Hash.new(0)
      spelled = {}
      @creator.videos.where(role: %w[official clips guest full_stream]).where(score: Evidence::UNSURE..).where.not(description: nil).group_by(&:creator_channel_id)
        .each_value do |videos|
        credited = videos.flat_map { |video| accounts("#{video.title}\n#{video.description}").uniq { |name, _| name.downcase } }
        by_name = credited.group_by { |name, _| name.downcase }
        by_name.each do |key, all|
          # In every description is the channel's own signature, not company.
          next if videos.size > 2 && all.size > videos.size / 2

          counts[key] += all.size
          spelled[key] ||= all.first
        end
      end
      counts.select { |_, count| count >= 2 }.sort_by { |key, count| [ -count, key ] }.first(MOST).map do |key, count|
        name, url = spelled.fetch(key)
        { "name" => name, "url" => url, "videos" => count }
      end
    end

    # [name, link] for each account named that isn't the creator's.
    sig { params(text: String).returns(T::Array[[ String, String ]]) }
    def accounts(text)
      linked = text.scan(TWITCH).flatten.map { |name| [ name, "https://www.twitch.tv/#{name}" ] } +
               text.scan(YOUTUBE).flatten.map { |name| name.sub(/[.-]+\z/, "") }.map { |name| [ name, "https://www.youtube.com/@#{name}" ] }
      linked.reject { |name, _| NOT_PEOPLE.include?(name.downcase) || theirs?(name) }
    end

    sig { params(name: String).returns(T::Boolean) }
    def theirs?(name)
      @theirs ||= T.let((@subject.names.map(&:text) + @subject.handles + @subject.mentions + @subject.accounts.map { |account| account.split("/").last.to_s })
        .to_set { |own| plain(own) }, T.nilable(T::Set[String]))
      own = plain(name)
      @theirs.any? { |mine| mine.length >= 4 && own.include?(mine) } || @theirs.include?(own)
    end

    sig { params(text: String).returns(String) }
    def plain(text) = text.downcase.gsub(/[^[:alnum:]]/, "")

    sig { returns(T::Array[T::Hash[String, T.untyped]]) }
    def topics
      titles = @creator.videos.where(creator_channel_id: @creator.channels.where(role: Role::Official.serialize).select(:id)).order(published_at: :desc).limit(200).pluck(:title)
      named = titles.flat_map { |title| title.scan(IN_BRACKETS).flatten.map(&:strip).uniq }.reject { |text| text.match?(/\A[\d\W]+\z/) || NOT_TOPICS.match?(text) || @subject.named_surely?(text) }
      named.group_by(&:downcase).select { |_, all| all.size >= 2 }.sort_by { |key, all| [ -all.size, key ] }.first(MOST)
        .map { |_, all| { "name" => all.first, "videos" => all.size } }
    end
  end
end
