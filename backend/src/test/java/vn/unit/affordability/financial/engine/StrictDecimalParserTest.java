package vn.unit.affordability.financial.engine;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class StrictDecimalParserTest {

    @Test
    void parse_validPlainDecimals_succeeds() {
        assertThat(StrictDecimalParser.parse("25000000")).isEqualByComparingTo("25000000");
        assertThat(StrictDecimalParser.parse("6999999.6")).isEqualByComparingTo("6999999.6");
        assertThat(StrictDecimalParser.parse("0.333333")).isEqualByComparingTo("0.333333");
        assertThat(StrictDecimalParser.parse("-1500000.25")).isEqualByComparingTo("-1500000.25");
        assertThat(StrictDecimalParser.parse("123456789012345678.123456"))
                .isEqualByComparingTo("123456789012345678.123456");
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "",
            " ",
            " 100",
            "100 ",
            "10,000,000",
            "10_000_000",
            "1e6",
            "1E+6",
            "NaN",
            "Infinity",
            "-Infinity",
            "+1000",
            ".5",
            "100.",
            "1234567890123456789",
            "0.1234567"
    })
    void parse_invalidFormats_throwsIllegalArgument(String raw) {
        assertThatThrownBy(() -> StrictDecimalParser.parse(raw))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void parseNonNegative_negativeValue_throwsIllegalArgument() {
        assertThatThrownBy(() -> StrictDecimalParser.parseNonNegative("-0.01"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void formatNormalized_stripsTrailingZerosWithoutScientificNotation() {
        assertThat(StrictDecimalParser.formatNormalized(new BigDecimal("7000000.00"))).isEqualTo("7000000");
        assertThat(StrictDecimalParser.formatNormalized(new BigDecimal("0.0000"))).isEqualTo("0");
        assertThat(StrictDecimalParser.formatNormalized(new BigDecimal("0.3200"))).isEqualTo("0.32");
    }
}
