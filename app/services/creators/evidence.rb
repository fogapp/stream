# typed: strict
# frozen_string_literal: true

module Creators
  # Whether a video is one of a creator's, and why (PROPOSAL §5.6): what
  # its title and description say, and what its channel usually posts. No
  # model: each reason is something a person can check for themselves, and a
  # name that others share is never enough on its own.
  #
  # A score is how sure it is that the creator is in the video. At SURE and
  # above a channel someone included may download it by itself; between
  # UNSURE and SURE it waits for a person; below, it's set aside.
  # `bin/rails creators:evaluate` measures it on real, labelled videos.
  module Evidence
    extend T::Sig

    SURE = 0.85
    UNSURE = 0.4

    # A channel whose recent uploads this share link to or name the
    # creator is a channel about them.
    DEDICATED = 0.6
    # Fewer recent uploads than this say nothing about a channel.
    ENOUGH_UPLOADS = 3

    # As long as a stream: three hours.
    FULL_STREAM_SECONDS = T.let(3 * 3600, Integer)
    FULL_STREAM = /\bvods?\b|\bfull (?:stream|vod|broadcast)\b/i

    # Somebody talking about a person rather than to them.
    ABOUT = /
      \b(?:situations?|drama|apolog(?:y|ies|ized?)|exposed?s?|exposing|downfall|allegations|fallout|controvers(?:y|ial)|cancell?ed|crash\s?out|
      rant|reacts?(?:\s+to)?|reaction|respon(?:ds?|ses?)\s+to|response\s+is|defend(?:s|ed|ing)?|lies?|fak(?:e|ed|es|ing)|investigated?|
      cheat(?:s|ed|ing|er)?|ragebait|opinion\s+of|thoughts\s+on|talks?\s+about|learns?\s+about|history\s+of|story|how\s+\S+\s+(?:became|won)|
      animation|rap|using\s+ai|worse|book)\b
    /ix
    # A person sat down with somebody.
    GUEST = /
      \b(?:ft|feat|featuring|interview(?:s|ed)?|podcast|guest|with|w|joins?|joined|meets?|met|asks?|answers|asked|conversation|
      last\s+meal|exit\s+interview|q\s?&\s?a|spent\s+a\s+day|discusses|on)\b
    /ix

    class Reason < T::Struct
      extend T::Sig

      const :kind, String
      const :text, String

      sig { returns(T::Hash[String, String]) }
      def as_row = { "kind" => kind, "text" => text }
    end

    # What a channel usually posts, from its last uploads.
    class Profile < T::Struct
      extend T::Sig

      const :uploads, Integer
      const :linked, Float
      const :named, Float
      # The channel's own description names or links to them: a show they're on.
      const :hosted, T::Boolean, default: false

      sig { returns(T::Boolean) }
      def known? = uploads >= ENOUGH_UPLOADS

      sig { returns(T::Boolean) }
      def dedicated? = known? && [ linked, named ].max >= DEDICATED

      sig { returns(T::Boolean) }
      def credits? = known? && linked >= DEDICATED
    end

    class Item < T::Struct
      const :title, String
      const :channel_id, String
      const :channel_title, String, default: ""
      const :description, T.nilable(String), default: nil
      const :duration, T.nilable(Float), default: nil
    end

    class Judgement < T::Struct
      extend T::Sig

      const :role, Role
      const :score, Float
      const :reasons, T::Array[Reason]

      sig { returns(T::Boolean) }
      def sure? = score >= SURE && role.features?

      sig { returns(T::Boolean) }
      def unsure? = !sure? && score >= UNSURE
    end

    # A channel's profile, from its recent uploads: [title, description].
    sig { params(subject: Subject, uploads: T::Array[[ String, String ]], about: String).returns(Profile) }
    def self.profile(subject, uploads, about: "")
      hosted = subject.linked?(about) || subject.named_surely?(about)
      return Profile.new(uploads: 0, linked: 0.0, named: 0.0, hosted: hosted) if uploads.empty?

      share = ->(count) { (count.to_f / uploads.size).round(3) }
      Profile.new(
        uploads: uploads.size, hosted: hosted,
        linked: share.call(uploads.count { |title, description| subject.linked?("#{title}\n#{description}") }),
        named: share.call(uploads.count { |title, description| subject.named_surely?("#{title}\n#{description}") })
      )
    end

    sig { params(subject: Subject, item: Item, profile: T.nilable(Profile)).returns(Judgement) }
    def self.judge(subject, item, profile = nil)
      if subject.channel_ids.include?(item.channel_id)
        return verdict(item, Role::Official, 1.0, [ Reason.new(kind: "own_channel", text: "On their own channel") ])
      end

      reasons = T.let([], T::Array[Reason])
      linked = subject.linked?("#{item.title}\n#{item.description}")
      surely = subject.named_surely?(item.title)
      maybe = subject.named_maybe?(item.title)
      dedicated = profile&.dedicated? || false
      reasons << Reason.new(kind: "linked", text: "Links to their channel or accounts") if linked
      reasons << Reason.new(kind: "named", text: "Names them in the title") if surely
      reasons << Reason.new(kind: "maybe_named", text: "The title has a name they share with others") if maybe && !surely
      reasons << channel_reason(profile) if profile && dedicated

      return dedicated_channel(item, linked, surely, profile.credits?, subject.talked_about?(item.title), reasons) if profile && dedicated
      return elsewhere(subject, item, linked, surely, reasons) if linked || surely || maybe

      if profile&.hosted
        reasons << Reason.new(kind: "host", text: "The channel's own description names them")
        return verdict(item, Role::Guest, 0.6, reasons)
      end

      verdict(item, Role::Unrelated, 0.05, [ Reason.new(kind: "nothing", text: "Nothing in it names or links to them") ])
    end

    sig { params(profile: Profile).returns(Reason) }
    def self.channel_reason(profile)
      verb, share = profile.linked >= profile.named ? [ "link to", profile.linked ] : [ "name", profile.named ]
      Reason.new(kind: "channel", text: "#{(share * 100).round}% of the channel's recent uploads #{verb} them")
    end

    # A channel that's about them. One that links back to them cuts its
    # uploads from what they make. One that only names them may be talking
    # about them instead, so a title that reads that way is a person's call.
    sig { params(item: Item, linked: T::Boolean, surely: T::Boolean, credits: T::Boolean, talked_about: T::Boolean, reasons: T::Array[Reason]).returns(Judgement) }
    def self.dedicated_channel(item, linked, surely, credits, talked_about, reasons)
      if talked_about
        reasons << Reason.new(kind: "about", text: "The title reads as somebody else talking about them")
        return verdict(item, Role::Clips, 0.6, reasons)
      end

      about = ABOUT.match(item.title)
      if about && !linked && !credits
        reasons << Reason.new(kind: "about", text: "The title reads as talking about them (“#{about[0]}”)")
        return verdict(item, Role::Clips, 0.6, reasons)
      end

      verdict(item, Role::Clips, linked || surely ? 0.95 : 0.88, reasons)
    end
    private_class_method :dedicated_channel

    # Somebody else's channel: are they in it, or is it about them?
    sig { params(subject: Subject, item: Item, linked: T::Boolean, surely: T::Boolean, reasons: T::Array[Reason]).returns(Judgement) }
    def self.elsewhere(subject, item, linked, surely, reasons)
      about = ABOUT.match(item.title)
      guest = GUEST.match(item.title)
      if about && !linked
        reasons << Reason.new(kind: "about", text: "The title reads as talking about them (“#{about[0]}”)")
        return verdict(item, Role::About, 0.2, reasons)
      end

      reasons << Reason.new(kind: "guest", text: "The title reads as an appearance (“#{guest[0]}”)") if guest
      score = if linked && guest then 0.9
      elsif linked then 0.7
      elsif surely && guest then 0.75
      elsif surely then 0.55
      else shared_name(subject, item, guest, reasons)
      end
      verdict(item, score >= UNSURE ? Role::Guest : Role::Unrelated, score, reasons)
    end
    private_class_method :elsewhere

    # Only a name others have too: what it's about has to agree.
    sig { params(subject: Subject, item: Item, guest: T.nilable(MatchData), reasons: T::Array[Reason]).returns(Float) }
    def self.shared_name(subject, item, guest, reasons)
      topical = subject.topical?("#{item.title} #{item.description}")
      reasons << Reason.new(kind: "topic", text: "It's about what they usually make") if topical
      return 0.5 if topical || guest

      subject.named_likely?(item.title) ? 0.4 : 0.3
    end
    private_class_method :shared_name

    # By its length, or its channel's word for it.
    sig { params(title: String, duration: T.nilable(Float)).returns(T::Boolean) }
    def self.full_stream?(title, duration) = duration.to_f >= FULL_STREAM_SECONDS || FULL_STREAM.match?(title)

    # Three hours of anything they're in is a full stream (PROPOSAL §5.6):
    # never fetched unless someone picks it.
    sig { params(item: Item, role: Role, score: Float, reasons: T::Array[Reason]).returns(Judgement) }
    def self.verdict(item, role, score, reasons)
      long = item.duration.to_f >= FULL_STREAM_SECONDS || (role == Role::Clips && full_stream?(item.title, item.duration))
      if long && role.features?
        role = Role::FullStream
        reasons += [ Reason.new(kind: "long", text: "As long as a full stream") ]
      end
      Judgement.new(role: role, score: score, reasons: reasons)
    end
    private_class_method :verdict
  end
end
