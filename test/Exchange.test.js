import { expect } from "chai";
import hre from "hardhat";
import "@nomicfoundation/hardhat-ethers-chai-matchers";

const { ethers } = await hre.network.connect();

const toWei = (value) => ethers.parseEther(value.toString());

const fromWei = (value) =>
  ethers.formatEther(
    typeof value === "string" ? value : value.toString()
  );

const getBalance = async (address) => {
  // Handle both contract objects and string addresses
  const addr = typeof address === 'string' ? address : await address.getAddress();
  return await ethers.provider.getBalance(addr);
};

const getAddress = async (contract) => {
  return await contract.getAddress();
};

const createExchange = async (factory, tokenAddress, sender) => {
  const exchangeAddress = await factory
    .connect(sender)
    .createExchange.staticCall(tokenAddress);

  await factory.connect(sender).createExchange(tokenAddress);

  const Exchange = await ethers.getContractFactory("Exchange");

  return await Exchange.attach(exchangeAddress);
};

describe("Exchange", () => {
  let owner;
  let user;
  let exchange;
  let token;

  beforeEach(async () => {
    [owner, user] = await ethers.getSigners();

    const Token = await ethers.getContractFactory("Token");
    token = await Token.deploy("Token", "TKN", toWei(1000000));
    await token.waitForDeployment();

    const Exchange = await ethers.getContractFactory("Exchange");
    exchange = await Exchange.deploy(await token.getAddress());
    await exchange.waitForDeployment();
  });

  it("is deployed", async () => {
    expect(await exchange.getAddress()).to.be.properAddress;
    expect(await exchange.name()).to.equal("Zuniswap-V1");
    expect(await exchange.symbol()).to.equal("ZUNI-V1");
    expect(await exchange.totalSupply()).to.equal(0n);
    expect(await exchange.factoryAddress()).to.equal(owner.address);
  });

  describe("addLiquidity", async () => {
    describe("empty reserves", async () => {
      it("adds liquidity", async () => {
        await token.approve(await getAddress(exchange), toWei(200));
        await exchange.addLiquidity(toWei(200), { value: toWei(100) });

        expect(await getBalance(exchange)).to.equal(toWei(100));
        expect(await exchange.getReserve()).to.equal(toWei(200));
      });

      it("mints LP tokens", async () => {
        await token.approve(await getAddress(exchange), toWei(200));
        await exchange.addLiquidity(toWei(200), { value: toWei(100) });

        expect(await exchange.balanceOf(owner.address)).to.eq(toWei(100));
        expect(await exchange.totalSupply()).to.eq(toWei(100));
      });

      it("allows zero amounts", async () => {
        await token.approve(await getAddress(exchange), 0);
        await exchange.addLiquidity(0, { value: 0 });

        expect(await getBalance(exchange)).to.equal(0n);
        expect(await exchange.getReserve()).to.equal(0n);
      });
    });

    describe("existing reserves", async () => {
      beforeEach(async () => {
        await token.approve(await getAddress(exchange), toWei(300));
        await exchange.addLiquidity(toWei(200), { value: toWei(100) });
      });

      it("preserves exchange rate", async () => {
        await exchange.addLiquidity(toWei(200), { value: toWei(50) });

        expect(await getBalance(exchange)).to.equal(toWei(150));
        expect(await exchange.getReserve()).to.equal(toWei(300));
      });

      it("mints LP tokens", async () => {
        await exchange.addLiquidity(toWei(200), { value: toWei(50) });

        expect(await exchange.balanceOf(owner.address)).to.eq(toWei(150));
        expect(await exchange.totalSupply()).to.eq(toWei(150));
      });

      it("fails when not enough tokens", async () => {
        await expect(
          exchange.addLiquidity(toWei(50), { value: toWei(50) })
        ).to.be.revertedWith("insufficient token amount");
      });
    });
  });

  describe("removeLiquidity", async () => {
    beforeEach(async () => {
      await token.approve(await getAddress(exchange), toWei(300));
      await exchange.addLiquidity(toWei(200), { value: toWei(100) });
    });

    it("removes some liquidity", async () => {
      const userEtherBalanceBefore = await getBalance(owner.address);
      const userTokenBalanceBefore = await token.balanceOf(owner.address);

      await exchange.removeLiquidity(toWei(25));

      expect(await exchange.getReserve()).to.equal(toWei(150));
      expect(await getBalance(exchange)).to.equal(toWei(75));

      const userEtherBalanceAfter = await getBalance(owner.address);
      const userTokenBalanceAfter = await token.balanceOf(owner.address);

      // Check balance is close to 25 ETH (allowing for gas fees)
      expect(
        parseFloat(fromWei(userEtherBalanceAfter - userEtherBalanceBefore))
      ).to.be.closeTo(25, 0.01); // 25 - gas fees

      expect(
        fromWei(userTokenBalanceAfter - userTokenBalanceBefore)
      ).to.equal("50.0");
    });

    it("removes all liquidity", async () => {
      const userEtherBalanceBefore = await getBalance(owner.address);
      const userTokenBalanceBefore = await token.balanceOf(owner.address);

      await exchange.removeLiquidity(toWei(100));

      expect(await exchange.getReserve()).to.equal(toWei(0));
      expect(await getBalance(exchange)).to.equal(toWei(0));

      const userEtherBalanceAfter = await getBalance(owner.address);
      const userTokenBalanceAfter = await token.balanceOf(owner.address);

      // Check balance is close to 100 ETH (allowing for gas fees)
      expect(
        parseFloat(fromWei(userEtherBalanceAfter - userEtherBalanceBefore))
      ).to.be.closeTo(100, 0.01); // 100 - gas fees

      expect(
        fromWei(userTokenBalanceAfter - userTokenBalanceBefore)
      ).to.equal("200.0");
    });

    it("pays for provided liquidity", async () => {
      const userEtherBalanceBefore = await getBalance(owner.address);
      const userTokenBalanceBefore = await token.balanceOf(owner.address);

      await exchange
        .connect(user)
        .ethToTokenSwap(toWei(18), { value: toWei(10) });

      await exchange.removeLiquidity(toWei(100));

      expect(await exchange.getReserve()).to.equal(toWei(0));
      expect(await getBalance(exchange)).to.equal(toWei(0));
      expect(fromWei(await token.balanceOf(user.address))).to.equal(
        "18.01637852593266606"
      );

      const userEtherBalanceAfter = await getBalance(owner.address);
      const userTokenBalanceAfter = await token.balanceOf(owner.address);

      // Check balance is close to 110 ETH (allowing for gas fees)
      expect(
        parseFloat(fromWei(userEtherBalanceAfter - userEtherBalanceBefore))
      ).to.be.closeTo(110, 0.01); // 110 - gas fees

      expect(
        fromWei(userTokenBalanceAfter - userTokenBalanceBefore)
      ).to.equal("181.98362147406733394");
    });

    it("burns LP-tokens", async () => {
      await expect(() =>
        exchange.removeLiquidity(toWei(25))
      ).to.changeTokenBalance(exchange, owner, toWei(-25));

      expect(await exchange.totalSupply()).to.equal(toWei(75));
    });

    it("doesn't allow invalid amount", async () => {
      await expect(exchange.removeLiquidity(toWei(100.1))).to.be.revertedWith(
        "burn amount exceeds balance"
      );
    });
  });

  describe("getTokenAmount", async () => {
    it("returns correct token amount", async () => {
      await token.approve(await getAddress(exchange), toWei(2000));
      await exchange.addLiquidity(toWei(2000), { value: toWei(1000) });

      let tokensOut = await exchange.getTokenAmount(toWei(1));
      expect(fromWei(tokensOut)).to.equal("1.978041738678708079");

      tokensOut = await exchange.getTokenAmount(toWei(100));
      expect(fromWei(tokensOut)).to.equal("180.1637852593266606");

      tokensOut = await exchange.getTokenAmount(toWei(1000));
      expect(fromWei(tokensOut)).to.equal("994.974874371859296482");
    });
  });

  describe("getEthAmount", async () => {
    it("returns correct ether amount", async () => {
      await token.approve(await getAddress(exchange), toWei(2000));
      await exchange.addLiquidity(toWei(2000), { value: toWei(1000) });

      let ethOut = await exchange.getEthAmount(toWei(2));
      expect(fromWei(ethOut)).to.equal("0.989020869339354039");

      ethOut = await exchange.getEthAmount(toWei(100));
      expect(fromWei(ethOut)).to.equal("47.16531681753215817");

      ethOut = await exchange.getEthAmount(toWei(2000));
      expect(fromWei(ethOut)).to.equal("497.487437185929648241");
    });
  });

  describe("ethToTokenTransfer", async () => {
    beforeEach(async () => {
      await token.approve(await getAddress(exchange), toWei(2000));
      await exchange.addLiquidity(toWei(2000), { value: toWei(1000) });
    });

    it("transfers at least min amount of tokens to recipient", async () => {
      const userBalanceBefore = await getBalance(user.address);

      await exchange
        .connect(user)
        .ethToTokenTransfer(toWei(1.97), user.address, { value: toWei(1) });

      const userBalanceAfter = await getBalance(user.address);
      // Check balance decreased by approximately 1 ETH (transaction value + gas)
      expect(parseFloat(fromWei(userBalanceAfter - userBalanceBefore))).to.be.closeTo(-1, 0.01);

      const userTokenBalance = await token.balanceOf(user.address);
      expect(fromWei(userTokenBalance)).to.equal("1.978041738678708079");

      const exchangeEthBalance = await getBalance(exchange);
      expect(fromWei(exchangeEthBalance)).to.equal("1001.0");

      const exchangeTokenBalance = await token.balanceOf(await getAddress(exchange));
      expect(fromWei(exchangeTokenBalance)).to.equal("1998.021958261321291921");
    });
  });

  describe("ethToTokenSwap", async () => {
    beforeEach(async () => {
      await token.approve(await getAddress(exchange), toWei(2000));
      await exchange.addLiquidity(toWei(2000), { value: toWei(1000) });
    });

    it("transfers at least min amount of tokens", async () => {
      const userBalanceBefore = await getBalance(user.address);

      await exchange
        .connect(user)
        .ethToTokenSwap(toWei(1.97), { value: toWei(1) });

      const userBalanceAfter = await getBalance(user.address);
      // Check balance decreased by approximately 1 ETH (transaction value + gas)
      expect(parseFloat(fromWei(userBalanceAfter - userBalanceBefore))).to.be.closeTo(-1, 0.01);

      const userTokenBalance = await token.balanceOf(user.address);
      expect(fromWei(userTokenBalance)).to.equal("1.978041738678708079");

      const exchangeEthBalance = await getBalance(exchange);
      expect(fromWei(exchangeEthBalance)).to.equal("1001.0");

      const exchangeTokenBalance = await token.balanceOf(await getAddress(exchange));
      expect(fromWei(exchangeTokenBalance)).to.equal("1998.021958261321291921");
    });

    it("affects exchange rate", async () => {
      let tokensOut = await exchange.getTokenAmount(toWei(10));
      expect(fromWei(tokensOut)).to.equal("19.605901574413308248");

      await exchange
        .connect(user)
        .ethToTokenSwap(toWei(9), { value: toWei(10) });

      tokensOut = await exchange.getTokenAmount(toWei(10));
      expect(fromWei(tokensOut)).to.equal("19.223356774598792281");
    });

    it("fails when output amount is less than min amount", async () => {
      await expect(
        exchange.connect(user).ethToTokenSwap(toWei(2), { value: toWei(1) })
      ).to.be.revertedWith("insufficient output amount");
    });

    it("allows zero swaps", async () => {
      await exchange
        .connect(user)
        .ethToTokenSwap(toWei(0), { value: toWei(0) });

      const userTokenBalance = await token.balanceOf(user.address);
      expect(fromWei(userTokenBalance)).to.equal("0.0");

      const exchangeEthBalance = await getBalance(exchange);
      expect(fromWei(exchangeEthBalance)).to.equal("1000.0");

      const exchangeTokenBalance = await token.balanceOf(await getAddress(exchange));
      expect(fromWei(exchangeTokenBalance)).to.equal("2000.0");
    });
  });

  describe("tokenToEthSwap", async () => {
    beforeEach(async () => {
      await token.transfer(user.address, toWei(22));
      await token.connect(user).approve(await getAddress(exchange), toWei(22));

      await token.approve(await getAddress(exchange), toWei(2000));
      await exchange.addLiquidity(toWei(2000), { value: toWei(1000) });
    });

    it("transfers at least min amount of tokens", async () => {
      const userBalanceBefore = await getBalance(user.address);
      const exchangeBalanceBefore = await getBalance(exchange);

      await exchange.connect(user).tokenToEthSwap(toWei(2), toWei(0.9));

      const userBalanceAfter = await getBalance(user.address);
      // Check balance increased by approximately 0.989 ETH (swap amount - gas)
      expect(parseFloat(fromWei(userBalanceAfter - userBalanceBefore))).to.be.closeTo(0.989, 0.01);

      const userTokenBalance = await token.balanceOf(user.address);
      expect(fromWei(userTokenBalance)).to.equal("20.0");

      const exchangeBalanceAfter = await getBalance(exchange);
      expect(fromWei(exchangeBalanceAfter - exchangeBalanceBefore)).to.equal(
        "-0.989020869339354039"
      );

      const exchangeTokenBalance = await token.balanceOf(await getAddress(exchange));
      expect(fromWei(exchangeTokenBalance)).to.equal("2002.0");
    });

    it("affects exchange rate", async () => {
      let ethOut = await exchange.getEthAmount(toWei(20));
      expect(fromWei(ethOut)).to.equal("9.802950787206654124");

      await exchange.connect(user).tokenToEthSwap(toWei(20), toWei(9));

      ethOut = await exchange.getEthAmount(toWei(20));
      expect(fromWei(ethOut)).to.equal("9.61167838729939614");
    });

    it("fails when output amount is less than min amount", async () => {
      await expect(
        exchange.connect(user).tokenToEthSwap(toWei(2), toWei(1.0))
      ).to.be.revertedWith("insufficient output amount");
    });

    it("allows zero swaps", async () => {
      const userBalanceBefore = await getBalance(user.address);
      await exchange.connect(user).tokenToEthSwap(toWei(0), toWei(0));

      const userBalanceAfter = await getBalance(user.address);
      // Check balance decreased only by gas (no actual swap value)
      expect(parseFloat(fromWei(userBalanceAfter - userBalanceBefore))).to.be.closeTo(0, 0.001);

      const userTokenBalance = await token.balanceOf(user.address);
      expect(fromWei(userTokenBalance)).to.equal("22.0");

      const exchangeEthBalance = await getBalance(exchange);
      expect(fromWei(exchangeEthBalance)).to.equal("1000.0");

      const exchangeTokenBalance = await token.balanceOf(await getAddress(exchange));
      expect(fromWei(exchangeTokenBalance)).to.equal("2000.0");
    });
  });

  describe("tokenToTokenSwap", async () => {
    it("swaps token for token", async () => {
      const Factory = await ethers.getContractFactory("Factory");
      const Token = await ethers.getContractFactory("Token");

      const factory = await Factory.deploy();
      const token = await Token.deploy("TokenA", "AAA", toWei(1000000));
      const token2 = await Token.connect(user).deploy(
        "TokenB",
        "BBBB",
        toWei(1000000)
      );

      await factory.waitForDeployment();
      await token.waitForDeployment();
      await token2.waitForDeployment();

      const exchange = await createExchange(factory, await getAddress(token), owner);
      const exchange2 = await createExchange(factory, await getAddress(token2), user);

      await token.approve(await getAddress(exchange), toWei(2000));
      await exchange.addLiquidity(toWei(2000), { value: toWei(1000) });

      await token2.connect(user).approve(await getAddress(exchange2), toWei(1000));
      await exchange2
        .connect(user)
        .addLiquidity(toWei(1000), { value: toWei(1000) });

      expect(await token2.balanceOf(owner.address)).to.equal(0n);

      await token.approve(await getAddress(exchange), toWei(10));
      await exchange.tokenToTokenSwap(toWei(10), toWei(4.8), await getAddress(token2));

      expect(fromWei(await token2.balanceOf(owner.address))).to.equal(
        "4.852698493489877956"
      );

      expect(await token.balanceOf(user.address)).to.equal(0n);

      await token2.connect(user).approve(await getAddress(exchange2), toWei(10));
      await exchange2
        .connect(user)
        .tokenToTokenSwap(toWei(10), toWei(19.6), await getAddress(token));

      expect(fromWei(await token.balanceOf(user.address))).to.equal(
        "19.602080509528011079"
      );
    });
  });
});