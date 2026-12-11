package vn.unit.affordability.shared.security.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.unit.affordability.shared.dto.ApiResponse;
import vn.unit.affordability.shared.security.dto.LoginRequest;
import vn.unit.affordability.shared.security.dto.LoginResponse;
import vn.unit.affordability.shared.security.dto.SessionResponse;
import vn.unit.affordability.shared.security.dto.UserProfileResponse;
import vn.unit.affordability.shared.security.filter.JwtAuthenticationFilter;
import vn.unit.affordability.shared.security.service.CustomUserDetails;
import vn.unit.affordability.shared.security.service.JwtTokenProvider;

@RestController
@RequestMapping({"/api/auth", "/api/v1/auth"})
@RequiredArgsConstructor
@Tag(name = "Authentication", description = "Xác thực JWT và quản lý phiên đăng nhập theo Role")
public class AuthController {

    private final AuthenticationManager authenticationManager;
    private final JwtTokenProvider jwtTokenProvider;

    @PostMapping("/login")
    @Operation(summary = "Đăng nhập bằng employeeId và password, cấp JWT qua response và HttpOnly cookie")
    public ResponseEntity<?> login(
            @Valid @RequestBody LoginRequest request,
            HttpServletResponse servletResponse) {

        Authentication authentication = authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(request.getEmployeeId().trim(), request.getPassword())
        );

        CustomUserDetails userDetails = (CustomUserDetails) authentication.getPrincipal();

        if (StringUtils.hasText(request.getRole())
                && !userDetails.getRoleName().equalsIgnoreCase(request.getRole().trim())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(ApiResponse.error("ACCESS_DENIED", "Access denied for the selected role"));
        }

        String token = jwtTokenProvider.generateToken(userDetails);

        ResponseCookie cookie = ResponseCookie.from(JwtAuthenticationFilter.ACCESS_TOKEN_COOKIE, token)
                .httpOnly(true)
                .path("/")
                .maxAge(jwtTokenProvider.getExpirationSeconds())
                .sameSite("Lax")
                .build();
        servletResponse.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());

        LoginResponse body = LoginResponse.builder()
                .accessToken(token)
                .tokenType("Bearer")
                .authenticated(true)
                .role(userDetails.getRoleName())
                .user(UserProfileResponse.builder()
                        .id(userDetails.getId())
                        .employeeId(userDetails.getEmployeeId())
                        .fullName(userDetails.getFullName())
                        .email(userDetails.getEmail())
                        .role(userDetails.getRoleName())
                        .build())
                .build();

        return ResponseEntity.ok(body);
    }

    @GetMapping("/session")
    @Operation(summary = "Kiểm tra phiên đăng nhập hiện tại (tương thích Frontend auth-config.js)")
    public ResponseEntity<SessionResponse> getSession(@AuthenticationPrincipal CustomUserDetails userDetails) {
        return ResponseEntity.ok(toSessionResponse(userDetails));
    }

    @GetMapping("/me")
    @Operation(summary = "Lấy thông tin người dùng hiện tại từ JWT")
    public ResponseEntity<ApiResponse<SessionResponse>> getCurrentUser(
            @AuthenticationPrincipal CustomUserDetails userDetails) {
        return ResponseEntity.ok(ApiResponse.success(toSessionResponse(userDetails)));
    }

    @PostMapping("/logout")
    @Operation(summary = "Đăng xuất và xóa cookie phiên đăng nhập")
    public ResponseEntity<ApiResponse<Void>> logout(HttpServletResponse servletResponse) {
        ResponseCookie cookie = ResponseCookie.from(JwtAuthenticationFilter.ACCESS_TOKEN_COOKIE, "")
                .httpOnly(true)
                .path("/")
                .maxAge(0)
                .sameSite("Lax")
                .build();
        servletResponse.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        return ResponseEntity.ok(ApiResponse.success("Logged out successfully", null));
    }

    private SessionResponse toSessionResponse(CustomUserDetails userDetails) {
        return SessionResponse.builder()
                .authenticated(true)
                .role(userDetails.getRoleName())
                .id(userDetails.getId())
                .employeeId(userDetails.getEmployeeId())
                .fullName(userDetails.getFullName())
                .email(userDetails.getEmail())
                .build();
    }
}
