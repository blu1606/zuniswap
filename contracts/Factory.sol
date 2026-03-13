// SPDX-License-Identifier: SEE LICENSE IN LICENSE
pragma solidity ^0.8.0;

import "./Exchange.sol";

contract Factory {
    mapping (address => address) public tokenToExchange; 

    function createExchange(address _tokenAddress) public returns (address) {
        // ensure _tokenAddress is not zero address 0x00..00
        require(_tokenAddress != address(0), "invalid token address");
        // ensure token has not already in exchange (address is 0x00..00)
        require(
            tokenToExchange[_tokenAddress] == address(0),
            "exchange already exists"
        );

        Exchange exchange = new Exchange(_tokenAddress);
        tokenToExchange[_tokenAddress] = address(exchange);

        return address(exchange);
    }

    function getExchange(address _tokenAddress) public view returns (address) {
        return tokenToExchange[_tokenAddress];
    }
}