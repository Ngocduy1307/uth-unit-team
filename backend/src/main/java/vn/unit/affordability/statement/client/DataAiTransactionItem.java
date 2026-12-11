package vn.unit.affordability.statement.client;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DataAiTransactionItem {

    private String id;

    @JsonProperty("transaction_date")
    private String transactionDate;

    @JsonProperty("amount_vnd")
    private BigDecimal amountVnd;

    private String direction;

    private String description;

    private String category;

    @JsonProperty("classification_confidence")
    private BigDecimal classificationConfidence;

    @JsonProperty("source_page")
    private Integer sourcePage;

    @JsonProperty("source_row")
    private Integer sourceRow;
}
