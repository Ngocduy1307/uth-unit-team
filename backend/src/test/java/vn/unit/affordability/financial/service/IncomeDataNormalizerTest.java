package vn.unit.affordability.financial.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.LocalDate;
import java.time.YearMonth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class IncomeDataNormalizerTest {

    private IncomeDataNormalizer normalizer;

    @BeforeEach
    void setUp() {
        normalizer = new IncomeDataNormalizer();
    }

    @Test
    void normalizeVndAmount_supportsVietnameseAndPlainFormats() {
        assertThat(normalizer.normalizeVndAmount("25000000")).isEqualByComparingTo("25000000");
        assertThat(normalizer.normalizeVndAmount("25.000.000")).isEqualByComparingTo("25000000");
        assertThat(normalizer.normalizeVndAmount("25.000.000,50 VND")).isEqualByComparingTo("25000000.50");
        assertThat(normalizer.normalizeVndAmount("25,000,000.25 VNĐ")).isEqualByComparingTo("25000000.25");
        assertThat(normalizer.normalizeVndAmount("11000000₫")).isEqualByComparingTo("11000000");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "NaN", "Infinity", "1e6", "25.00.000", "abc"})
    void normalizeVndAmount_rejectsInvalidFormats(String raw) {
        assertThatThrownBy(() -> normalizer.normalizeVndAmount(raw))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void normalizeAndValidateCurrency_acceptsVndAndRejectsForeignCurrency() {
        assertThat(normalizer.normalizeAndValidateCurrency("vnd")).isEqualTo("VND");
        assertThat(normalizer.normalizeAndValidateCurrency("VNĐ")).isEqualTo("VND");
        assertThatThrownBy(() -> normalizer.normalizeAndValidateCurrency("USD"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void normalizeDateAndPeriod_supportsVietnameseFormats() {
        assertThat(normalizer.normalizeDate("19/11/2026")).isEqualTo(LocalDate.of(2026, 11, 19));
        assertThat(normalizer.normalizeDate("2026-11-19")).isEqualTo(LocalDate.of(2026, 11, 19));
        assertThat(normalizer.normalizePayPeriod("10/2026")).isEqualTo(YearMonth.of(2026, 10));
        assertThat(normalizer.normalizePayPeriod("2026-10")).isEqualTo(YearMonth.of(2026, 10));
    }

    @Test
    void preserveLeadingZeroIdentifier_keepsExactLeadingZeros() {
        assertThat(normalizer.preserveLeadingZeroIdentifier(" 00123456789 ")).isEqualTo("00123456789");
    }
}
