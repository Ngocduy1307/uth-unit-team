package vn.unit.affordability.statement.dto;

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
public class RawTransactionInput {

    private String accountId;
    private String transactionDate;
    private String bookingDate;
    private BigDecimal amount;
    private String currency;
    private String direction;
    private BigDecimal runningBalance;
    private String description;
    private Integer sourcePage;
    private Integer sourceRow;
    private String externalTransactionId;
    private String category;
}
