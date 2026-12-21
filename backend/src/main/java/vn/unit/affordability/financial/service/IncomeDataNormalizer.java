package vn.unit.affordability.financial.service;

import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Normalizes Vietnamese monetary values, currencies, dates, pay periods, and leading-zero identifiers
 * per RFP Annex G (VN 01), Annex C (DAT 01), and Jira KAN-151 / KAN-152.
 */
@Component
public class IncomeDataNormalizer {

    public static final String CORE_CURRENCY = "VND";

    private static final Pattern PLAIN_DECIMAL = Pattern.compile("^-?\\d{1,18}(\\.\\d{1,6})?$");
    private static final Pattern VN_DOT_THOUSANDS = Pattern.compile("^-?\\d{1,3}(\\.\\d{3})+(,\\d{1,6})?$");
    private static final Pattern US_COMMA_THOUSANDS = Pattern.compile("^-?\\d{1,3}(,\\d{3})+(\\.\\d{1,6})?$");
    private static final Pattern VN_COMMA_DECIMAL = Pattern.compile("^-?\\d{1,18},\\d{1,6}$");

    private static final List<DateTimeFormatter> SUPPORTED_DATE_FORMATS = List.of(
            DateTimeFormatter.ISO_LOCAL_DATE,
            DateTimeFormatter.ofPattern("dd/MM/yyyy"),
            DateTimeFormatter.ofPattern("dd-MM-yyyy"),
            DateTimeFormatter.ofPattern("d/M/yyyy")
    );

    private static final List<DateTimeFormatter> SUPPORTED_PERIOD_FORMATS = List.of(
            DateTimeFormatter.ofPattern("yyyy-MM"),
            DateTimeFormatter.ofPattern("MM/yyyy"),
            DateTimeFormatter.ofPattern("MM-yyyy")
    );

    /**
     * Parses raw VND monetary strings supporting plain decimals and Vietnamese/US thousand separators,
     * while strictly rejecting NaN, Infinity, scientific notation, and ambiguous malformed strings.
     */
    public BigDecimal normalizeVndAmount(String rawAmount) {
        if (rawAmount == null || rawAmount.isBlank()) {
            throw new IllegalArgumentException("Amount must not be null or blank");
        }
        String cleaned = rawAmount.trim()
                .replaceAll("(?i)\\s*(VND|VNĐ|Đ|₫)$", "")
                .trim();

        if (cleaned.isEmpty()
                || cleaned.equalsIgnoreCase("NaN")
                || cleaned.equalsIgnoreCase("Infinity")
                || cleaned.equalsIgnoreCase("-Infinity")
                || cleaned.contains("e")
                || cleaned.contains("E")) {
            throw new IllegalArgumentException("Unsupported or invalid monetary format: " + rawAmount);
        }

        String canonical;
        if (PLAIN_DECIMAL.matcher(cleaned).matches()) {
            canonical = cleaned;
        } else if (VN_DOT_THOUSANDS.matcher(cleaned).matches()) {
            canonical = cleaned.replace(".", "").replace(",", ".");
        } else if (US_COMMA_THOUSANDS.matcher(cleaned).matches()) {
            canonical = cleaned.replace(",", "");
        } else if (VN_COMMA_DECIMAL.matcher(cleaned).matches()) {
            canonical = cleaned.replace(",", ".");
        } else {
            throw new IllegalArgumentException("Ambiguous or malformed monetary string: " + rawAmount);
        }

        return new BigDecimal(canonical);
    }

    /**
     * Validates core VND currency only (RFP p. 3, VN 01).
     */
    public String normalizeAndValidateCurrency(String rawCurrency) {
        if (rawCurrency == null || rawCurrency.isBlank()) {
            throw new IllegalArgumentException("Currency must not be null or blank");
        }
        String normalized = rawCurrency.trim().toUpperCase(Locale.ROOT);
        if ("VNĐ".equals(normalized) || "Đ".equals(normalized) || "₫".equals(normalized)) {
            return CORE_CURRENCY;
        }
        if (!CORE_CURRENCY.equals(normalized)) {
            throw new IllegalArgumentException("Currency '" + rawCurrency + "' is outside core VND scope");
        }
        return CORE_CURRENCY;
    }

    public LocalDate normalizeDate(String rawDate) {
        if (rawDate == null || rawDate.isBlank()) {
            throw new IllegalArgumentException("Date must not be null or blank");
        }
        String trimmed = rawDate.trim();
        for (DateTimeFormatter formatter : SUPPORTED_DATE_FORMATS) {
            try {
                return LocalDate.parse(trimmed, formatter);
            } catch (DateTimeParseException ignored) {
                // Try next approved format
            }
        }
        throw new IllegalArgumentException("Unsupported date format: " + rawDate);
    }

    public YearMonth normalizePayPeriod(String rawPeriod) {
        if (rawPeriod == null || rawPeriod.isBlank()) {
            throw new IllegalArgumentException("Pay period must not be null or blank");
        }
        String trimmed = rawPeriod.trim();
        for (DateTimeFormatter formatter : SUPPORTED_PERIOD_FORMATS) {
            try {
                return YearMonth.parse(trimmed, formatter);
            } catch (DateTimeParseException ignored) {
                // Try next approved format
            }
        }
        throw new IllegalArgumentException("Unsupported pay period format: " + rawPeriod);
    }

    /**
     * Preserves leading-zero identifiers (account numbers, employee IDs) without numeric coercion (DAT 01, VN 01).
     */
    public String preserveLeadingZeroIdentifier(String rawId) {
        if (rawId == null || rawId.isBlank()) {
            throw new IllegalArgumentException("Identifier must not be null or blank");
        }
        return rawId.trim();
    }
}
