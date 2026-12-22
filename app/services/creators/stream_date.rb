# typed: strict
# frozen_string_literal: true

module Creators
  # The day of the stream a video was cut from (PROPOSAL §5.6), when its
  # title or description says: "Stream date: 12-21-2026", "streamed on: 5
  # nov 26", "NorthernLion's Dec 21 stream", "Bits and Banter [12/17/2026]".
  # One that says nothing has no day; when it was posted isn't when it was
  # streamed.
  module StreamDate
    extend T::Sig

    # A line of a description about where it's from. Others have dates of
    # their own: a tour, a birthday.
    ABOUT_IT = /stream|\bvod\b|recorded|broadcast/i
    MONTHS = T.let(%w[jan feb mar apr may jun jul aug sep oct nov dec].freeze, T::Array[String])
    MONTH = T.let("(?<month>#{MONTHS.join("|")})[a-z]*\\.?".freeze, String)
    YEAR = "(?:,?\\s+(?<year>20\\d\\d|\\d\\d)(?!\\d))?"
    # The day first, or "5 nov 26" would be the 26th.
    WORDED = T.let([
      /\b(?<day>\d{1,2})(?:st|nd|rd|th)?\s+#{MONTH}#{YEAR}/i, /\b#{MONTH}\s+(?<day>\d{1,2})(?!\d)(?:st|nd|rd|th)?#{YEAR}/i
    ].freeze, T::Array[Regexp])
    NUMBERED = %r{(?<!\d)(\d{1,4})([-/.])(\d{1,2})\2(\d{2,4})(?!\d)}
    # Longer ago than this when it was posted, and it's a date of something else.
    OLDEST = 400

    sig { params(title: String, description: T.nilable(String), posted: T.nilable(Date)).returns(T.nilable(Date)) }
    def self.of(title, description, posted)
      return nil if posted.nil?

      lines = [ title ] + description.to_s.lines.grep(ABOUT_IT)
      lines.each do |line|
        day = (numbered(line, posted) + worded(line, posted)).find { |date| (posted - date).to_i.between?(-1, OLDEST) }
        return day if day
      end
      nil
    end

    # Month first or day first: whichever is a day not after it was posted,
    # and the nearer when both are.
    sig { params(line: String, posted: Date).returns(T::Array[Date]) }
    def self.numbered(line, posted)
      line.scan(NUMBERED).flat_map do |first, _, second, third|
        a, b, c = [ first, second, third ].map { |part| part.to_s.to_i }
        ways = first.to_s.length == 4 ? [ [ a, b, c ] ] : [ [ full(c), a, b ], [ full(c), b, a ] ]
        ways.filter_map { |year, month, day| date(year, month, day) }.select { |date| date <= posted + 1 }.sort_by { |date| posted - date }
      end
    end
    private_class_method :numbered

    sig { params(line: String, posted: Date).returns(T::Array[Date]) }
    def self.worded(line, posted)
      WORDED.filter_map do |pattern|
        said = pattern.match(line) or next
        month = MONTHS.index(said[:month].to_s.downcase).to_i + 1
        year = said[:year] && full(said[:year].to_i)
        found = date(year || posted.year, month, said[:day].to_i)
        # No year means the last time that day came round.
        found = date(posted.year - 1, month, said[:day].to_i) if found && year.nil? && found > posted + 1
        found
      end
    end
    private_class_method :worded

    sig { params(year: T.nilable(Integer)).returns(Integer) }
    def self.full(year) = year.to_i < 100 ? 2000 + year.to_i : year.to_i
    private_class_method :full

    sig { params(year: T.nilable(Integer), month: T.nilable(Integer), day: T.nilable(Integer)).returns(T.nilable(Date)) }
    def self.date(year, month, day) = Date.valid_date?(year.to_i, month.to_i, day.to_i) ? Date.new(year.to_i, month.to_i, day.to_i) : nil
    private_class_method :date
  end
end
